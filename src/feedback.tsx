import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Mic, Square } from 'lucide-react-native';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import { C } from './theme';
import { S, Btn, Chip, Sheet } from './ui';
import { reportEvent, telemetryEnabled, DiagKind } from './telemetry';
import { pcCommandsEnabled, sendVoiceCommandToPC } from './pcCommands';

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Falta permiso para usar el micrófono. Podés escribirlo a mano.',
  'no-speech': 'No escuché nada. Probá de nuevo o escribí el mensaje.',
  'audio-capture': 'No pude acceder al micrófono. Revisá que no lo esté usando otra app.',
  'language-not-supported': 'El reconocimiento en español no está disponible en este equipo.',
  'service-not-allowed': 'El servicio de voz no está disponible. Podés escribir el mensaje.',
  network: 'El reconocimiento necesita internet en este equipo.',
  busy: 'El micrófono está ocupado por otra app. Probá de nuevo en un momento.',
  'too-many-requests': 'Hubo demasiados intentos seguidos. Esperá un momento.',
};

/**
 * Botón flotante de micrófono: dicta un error, mejora o función nueva con el
 * reconocimiento de voz nativo y lo envía al panel por el canal de diagnóstico.
 * Si el micrófono no está disponible, el mensaje se puede escribir a mano.
 */
export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<DiagKind>('suggestion');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speechNote, setSpeechNote] = useState('');
  const baseTextRef = useRef('');
  const finalTextRef = useRef('');

  const abortSpeech = useCallback(() => {
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {
      // El módulo no está disponible en este runtime (por ejemplo Expo Go).
    }
  }, []);

  useSpeechRecognitionEvent('start', () => {
    setListening(true);
    setSpeechNote('');
  });

  useSpeechRecognitionEvent('end', () => setListening(false));

  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript?.trim();
    if (!transcript) return;
    if (event.isFinal) {
      finalTextRef.current = [finalTextRef.current, transcript].filter(Boolean).join(' ');
    }
    setSpeechNote('');
    setText(
      [baseTextRef.current, finalTextRef.current, event.isFinal ? '' : transcript]
        .filter(Boolean)
        .join(' '),
    );
  });

  useSpeechRecognitionEvent('nomatch', () => {
    setSpeechNote('No se entendió. Probá de nuevo o escribí el mensaje.');
  });

  useSpeechRecognitionEvent('error', (event) => {
    setListening(false);
    if (event.error === 'aborted') return;
    setSpeechNote(ERROR_TEXT[event.error] ?? 'No se pudo usar el micrófono. Podés escribir el mensaje.');
  });

  useEffect(() => () => abortSpeech(), [abortSpeech]);

  const close = () => {
    abortSpeech();
    setListening(false);
    setOpen(false);
  };

  const toggleSpeech = async () => {
    if (listening) {
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        setListening(false);
      }
      return;
    }

    setSpeechNote('');
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Permiso de micrófono',
          'Para dictar necesitás permitir el micrófono. También podés escribir el mensaje a mano.',
          [
            { text: 'Escribir', style: 'cancel' },
            { text: 'Abrir ajustes', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }

      baseTextRef.current = text.trim();
      finalTextRef.current = '';
      ExpoSpeechRecognitionModule.start({
        lang: 'es-AR',
        interimResults: true,
        maxAlternatives: 1,
        continuous:
          Platform.OS === 'ios' ||
          (Platform.OS === 'android' && Number(Platform.Version) >= 33),
      });
    } catch {
      setSpeechNote('No se pudo iniciar el micrófono. Podés escribir el mensaje.');
    }
  };

  const send = async () => {
    const msg = text.trim();
    if (msg.length < 3) return Alert.alert('Falta el mensaje', 'Escribí o dictá tu error, cambio o idea.');
    const canTelemetry = telemetryEnabled();
    const canPc = pcCommandsEnabled();
    if (!canTelemetry && !canPc) return Alert.alert('No disponible', 'Configurá diagnóstico o la conexión de AppCommand.');
    abortSpeech();
    setBusy(true);
    let sentPc = false;
    let sentPanel = false;
    if (canPc) {
      try { await sendVoiceCommandToPC(msg, kind === 'error' ? 'voice_error' : 'voice_task'); sentPc = true; } catch {}
    }
    if (canTelemetry) {
      try { await reportEvent(kind, msg); sentPanel = true; } catch {}
    }
    setBusy(false);
    if (!sentPc && !sentPanel) return Alert.alert('No se pudo enviar', 'Revisá la conexión e intentá de nuevo.');
    setText('');
    setOpen(false);
    const where = [sentPc ? 'PC' : '', sentPanel ? 'panel' : ''].filter(Boolean).join(' y ');
    Alert.alert('Enviado', `Se envió a ${where}.`);
  };

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => {
          setSpeechNote('');
          setOpen(true);
        }}
        style={{ position: 'absolute', right: 18, bottom: 18, width: 56, height: 56, borderRadius: 28, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}
      >
        <Mic size={24} color="#fff" />
      </TouchableOpacity>

      <Sheet
        visible={open}
        title="Contanos un error o mejora"
        onClose={close}
        footer={<Btn title={busy ? 'Enviando...' : (pcCommandsEnabled() ? 'Enviar a PC / panel' : 'Enviar al panel')} onPress={send} />}
      >
        <Text style={[S.sub, { marginBottom: 10 }]}>Tocá el micrófono y hablá; podés corregir el texto antes de enviarlo. Se envía de forma anónima con la versión de la app y el panel lo recibe en segundos.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 }}>
          <Chip label="Error" active={kind === 'error'} onPress={() => setKind('error')} />
          <Chip label="Mejora o función nueva" active={kind === 'suggestion'} onPress={() => setKind('suggestion')} />
        </View>
      <TouchableOpacity
        onPress={toggleSpeech}
        accessibilityRole="button"
        accessibilityLabel={listening ? 'Detener dictado' : 'Dictar con voz'}
        style={{ alignSelf: 'center', width: 72, height: 72, borderRadius: 36, backgroundColor: listening ? C.accentDark : C.accent, alignItems: 'center', justifyContent: 'center', marginTop: 10 }}
      >
          {listening ? <Square size={28} color="#fff" fill="#fff" /> : <Mic size={30} color="#fff" />}
        </TouchableOpacity>
        <Text style={[S.small, { textAlign: 'center', marginTop: 8, marginBottom: 10 }]}>
          {listening ? 'Escuchando… tocá para detener' : 'Tocá para dictar'}
        </Text>
        {speechNote ? (
          <Text style={{ color: C.danger, fontSize: 12, textAlign: 'center', marginBottom: 10 }}>{speechNote}</Text>
        ) : null}
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          placeholder="Ej: al agendar un turno no me deja editar la fecha…"
          placeholderTextColor={C.sub}
          style={[S.input, { minHeight: 110, textAlignVertical: 'top' }]}
        />
      </Sheet>
    </>
  );
}

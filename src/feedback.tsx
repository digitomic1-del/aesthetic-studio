import React, { useState } from 'react';
import { Alert, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MessageCircle } from 'lucide-react-native';
import { C } from './theme';
import { S, Btn, Chip, Sheet } from './ui';
import { reportEvent, telemetryEnabled, DiagKind } from './telemetryCompat';
import { pcCommandsEnabled, sendVoiceCommandToPC } from './pcCommands';
import { DEV_TOOLS_ENABLED } from './buildFlags';

export function FeedbackButton() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<DiagKind>('suggestion');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  if (!DEV_TOOLS_ENABLED) return null;

  const send = async () => {
    const msg = text.trim();
    if (msg.length < 3) return Alert.alert('Falta el mensaje', 'Escribí tu error, cambio o idea.');
    const canTelemetry = telemetryEnabled();
    const canPc = pcCommandsEnabled();
    if (!canTelemetry && !canPc) return Alert.alert('No disponible', 'Configurá diagnóstico o la conexión de AppCommand.');
    setBusy(true);
    let sentPc = false;
    let sentPanel = false;
    if (canPc) {
      try {
        await sendVoiceCommandToPC(msg, kind === 'error' ? 'voice_error' : 'voice_task');
        sentPc = true;
      } catch {}
    }
    if (canTelemetry) {
      try {
        await reportEvent(kind, msg);
        sentPanel = true;
      } catch {}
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
      <TouchableOpacity activeOpacity={0.85} onPress={() => setOpen(true)}
        style={{ position: 'absolute', right: 18, bottom: 18, width: 56, height: 56, borderRadius: 28, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } }}>
        <MessageCircle size={24} color="#fff" />
      </TouchableOpacity>
      <Sheet visible={open} title="Contanos un error o mejora" onClose={() => setOpen(false)} footer={<Btn title={busy ? 'Enviando...' : (pcCommandsEnabled() ? 'Enviar a PC / panel' : 'Enviar al panel')} onPress={send} />}>
        <Text style={[S.sub, { marginBottom: 10 }]}>Escribí el mensaje y podrás corregirlo antes de enviarlo.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 }}>
          <Chip label="Error" active={kind === 'error'} onPress={() => setKind('error')} />
          <Chip label="Mejora o función nueva" active={kind === 'suggestion'} onPress={() => setKind('suggestion')} />
        </View>
        <TextInput value={text} onChangeText={setText} multiline placeholder="Describe el problema..." placeholderTextColor={C.sub} style={[S.input, { minHeight: 110, textAlignVertical: 'top' }]} />
      </Sheet>
    </>
  );
}

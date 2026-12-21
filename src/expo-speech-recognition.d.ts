declare module 'expo-speech-recognition' {
  export const ExpoSpeechRecognitionModule: any;
  export function useSpeechRecognitionEvent(name: string, cb: (event: any) => void): void;
}

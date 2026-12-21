export function pcCommandsEnabled(): boolean {
  return false;
}

export async function sendVoiceCommandToPC(_message: string, _kind?: string) {
  throw new Error('not_available');
}

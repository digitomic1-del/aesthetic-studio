const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts = [...(config.resolver.assetExts || []), 'wasm'];
const isProd = process.env.APP_ENV === 'production'
  || process.env.EXPO_PUBLIC_APP_ENV === 'production'
  || process.env.EAS_BUILD_PROFILE === 'production';

if (isProd) {
  const stubs = {
    telemetry: 'src/prod-stubs/telemetry.stub.tsx',
    appCommand: 'src/prod-stubs/appCommand.stub.ts',
    pcCommands: 'src/prod-stubs/pcCommands.stub.ts',
    feedback: 'src/prod-stubs/feedback.stub.tsx',
    'expo-speech-recognition': 'src/prod-stubs/speech.stub.ts',
  };
  const defaultResolveRequest = config.resolver.resolveRequest;

  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const key = Object.keys(stubs).find((name) => moduleName === name || moduleName.endsWith(`/${name}`));
    if (key) return { filePath: path.resolve(__dirname, stubs[key]), type: 'sourceFile' };
    if (defaultResolveRequest) return defaultResolveRequest(context, moduleName, platform);
    return context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = config;

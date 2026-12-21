const base = require('./app.base.json');

function withRemoveRecordAudio(config) {
  const { withAndroidManifest } = require('@expo/config-plugins');
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    manifest.manifest.$ = {
      ...(manifest.manifest.$ || {}),
      'xmlns:tools': 'http://schemas.android.com/tools',
    };
    const items = (manifest.manifest['uses-permission'] || []).filter((p) => {
      const name = p?.$?.['android:name'];
      return name !== 'android.permission.RECORD_AUDIO';
    });
    items.push({
      $: {
        'android:name': 'android.permission.RECORD_AUDIO',
        'tools:node': 'remove',
      },
    });
    manifest.manifest['uses-permission'] = items;
    return cfg;
  });
}

module.exports = ({ config }) => {
  const expo = { ...(base.expo || config || {}) };
  const env = process.env.APP_ENV || process.env.EXPO_PUBLIC_APP_ENV || process.env.EAS_BUILD_PROFILE || 'development';
  const isProd = env === 'production';
  const blockedPlugins = new Set(['expo-speech-recognition', '@react-native-voice/voice']);
  const plugins = (expo.plugins || []).filter((p) => {
    const name = Array.isArray(p) ? p[0] : p;
    return !(isProd && blockedPlugins.has(String(name)));
  });
  const android = { ...(expo.android || {}) };
  const blockedPerms = new Set(['android.permission.RECORD_AUDIO', 'RECORD_AUDIO']);
  android.permissions = (android.permissions || []).filter((p) => !(isProd && blockedPerms.has(String(p))));
  expo.plugins = plugins;
  expo.android = android;
  if (isProd) {
    expo.ios = { ...(expo.ios || {}), infoPlist: { ...((expo.ios || {}).infoPlist || {}) } };
    delete expo.ios.infoPlist.NSSpeechRecognitionUsageDescription;
    delete expo.ios.infoPlist.NSMicrophoneUsageDescription;
  }
  expo.extra = { ...(expo.extra || {}), appEnv: env, isProd };
  const out = { expo };
  return isProd ? withRemoveRecordAudio(out) : out;
};

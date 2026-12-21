const isProd = process.env.APP_ENV === 'production'
  || process.env.EXPO_PUBLIC_APP_ENV === 'production'
  || process.env.EAS_BUILD_PROFILE === 'production';

module.exports = {
  dependencies: isProd
    ? {
        'expo-speech-recognition': {
          platforms: {
            android: null,
            ios: null,
          },
        },
      }
    : {},
};

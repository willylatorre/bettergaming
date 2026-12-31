module.exports = () => {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  return {
    name: 'BetterGaming',
    slug: 'bettergaming',
    version: '0.1.1',
    scheme: 'bettergaming',
    orientation: 'portrait',
    platforms: ['ios', 'android'],
    userInterfaceStyle: 'dark',
    ios: { bundleIdentifier: 'dev.bettergaming.app', supportsTablet: true },
    android: { package: 'dev.bettergaming.app' },
    plugins: ['expo-router', 'expo-secure-store'],
    runtimeVersion: { policy: 'appVersion' },
    ...(projectId ? { updates: { url: 'https://u.expo.dev/' + projectId }, extra: { eas: { projectId } } } : { updates: { enabled: false } })
  };
};

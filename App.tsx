import "./global.css";
import React, { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import LaunchHubScreen, { ResourceId } from './src/screens/LaunchHubScreen';
import WorkspaceScreen from './src/screens/WorkspaceScreen';

export default function App() {
  const [activeScreen, setActiveScreen] = useState<'hub' | ResourceId>('hub');
  const [hasPlayedIntro, setHasPlayedIntro] = useState(false);

  const handleSelectResource = (id: ResourceId) => {
    setHasPlayedIntro(true);
    setActiveScreen(id);
  };

  return (
    <SafeAreaProvider>
      {activeScreen === 'hub' ? (
        <LaunchHubScreen
          onSelectResource={handleSelectResource}
          skipIntro={hasPlayedIntro}
        />
      ) : (
        <WorkspaceScreen onGoHome={() => setActiveScreen('hub')} />
      )}
    </SafeAreaProvider>
  );
}
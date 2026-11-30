import React from 'react';
import { LogBox, StatusBar } from 'react-native';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';
import { AppProvider } from './src/context/AppContext';
import { AppNavigator } from './src/navigation/AppNavigator';

if (LogBox && typeof LogBox.ignoreAllLogs === 'function') {
  LogBox.ignoreAllLogs(true);
}

export default function App(): React.JSX.Element {
  return (
    <SafeAreaProvider
      initialMetrics={initialWindowMetrics}
      style={{ flex: 1, backgroundColor: '#FFFFFF' }}>
      <AppProvider>
        <StatusBar barStyle="dark-content" />
        <AppNavigator />
      </AppProvider>
    </SafeAreaProvider>
  );
}

import { Stack } from 'expo-router';
import { StatusBarScrim } from '@/components/status-bar-scrim';
import { AppProviders } from '@/core/providers/app-providers';
import { AuthPromptHost } from '@/features/auth/components/auth-prompt';
import { useSession } from '@/features/auth/store/session.store';
import { ChatBridge } from '@/features/chat/components/chat-bridge';
import { PushBridge } from '@/features/notifications/components/push-bridge';
import { OpeningHost } from '@/features/splash/components/opening-screen';
import { useAppUpdate } from '@/core/version/app-update';
import { ForceUpdateScreen, UpdatePrompt, useVersionCheck } from '@/core/version/version-gate';

// Resume the saved session before the splash screen hides.
const restoreSession = () => useSession.getState().restore();

export default function RootLayout() {
  const blocked = useAppUpdate((s) => s.blocked);
  useVersionCheck();
  // A build the API no longer serves: the update screen is the whole app.
  if (blocked) {
    return (
      <AppProviders>
        <ForceUpdateScreen />
      </AppProviders>
    );
  }
  return (
    <AppProviders boot={restoreSession} overlay={<OpeningHost />}>
      <UpdatePrompt />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
        <Stack.Screen name="sign-up" options={{ presentation: 'modal' }} />
      </Stack>
      <StatusBarScrim />
      <AuthPromptHost />
      <PushBridge />
      <ChatBridge />
    </AppProviders>
  );
}

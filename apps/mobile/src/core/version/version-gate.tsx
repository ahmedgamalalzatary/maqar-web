import type { VersionPolicy } from '@mqr/shared';
import Constants from 'expo-constants';
import { Download } from 'lucide-react-native';
import { useEffect } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/button';
import { Sheet } from '@/components/sheet';
import { Txt } from '@/components/text';
import { apiFetch } from '@/core/api/api';
import { m, useT } from '@/core/i18n';
import { radius, useTheme } from '@/core/theme';
import { appBuild, checkAppVersion, dismissUpdate, useAppUpdate } from './app-update';

const readPolicy = () => apiFetch<VersionPolicy>('/app/version-policy', { anonymous: true });

/** Checks now and whenever the app comes back to the front; a check that cannot reach the API changes nothing. */
export function useVersionCheck(): void {
  useEffect(() => {
    const check = () => void checkAppVersion(readPolicy, appBuild(Constants.expoConfig, Platform.OS)).catch(() => undefined);
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, []);
}

/**
 * "حدّث التطبيق": this build is below the lowest working one, so it is the whole app until it is
 * updated; nothing closes it. No store button until both store pages are live (2026-12-01).
 */
export function ForceUpdateScreen() {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: colors.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
      <View style={[styles.tile, { backgroundColor: colors.accentSoft }]}>
        <Download size={36} color={colors.accentInk} strokeWidth={1.8} />
      </View>
      <Txt accessibilityRole="header" size={22} weight="bold" align="center">
        {t(m.update.updateTheApp)}
      </Txt>
      <Txt color="ink2" align="center" style={styles.message}>
        {t(m.update.thisVersionNoLongerWorks)}
      </Txt>
    </View>
  );
}

/** "في نسخة جديدة": a newer build exists; told once per build, "تمام" closes it. */
export function UpdatePrompt() {
  const t = useT();
  const offered = useAppUpdate((s) => s.offered);
  const close = () => void dismissUpdate();
  return (
    <Sheet open={offered} onClose={close} title={t(m.update.aNewVersionIsOut)}>
      <View style={styles.sheet}>
        <Txt color="ink2">{t(m.update.updateFromTheStore)}</Txt>
        <Button label={t(m.update.ok)} onPress={close} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 32, alignItems: 'center', justifyContent: 'center', gap: 12 },
  tile: { width: 80, height: 80, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  message: { maxWidth: 300 },
  sheet: { gap: 16, paddingTop: 8 },
});

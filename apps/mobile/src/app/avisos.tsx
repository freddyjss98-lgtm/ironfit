import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Notice } from '@/components/notice';
import { Screen } from '@/components/screen';
import { Body } from '@/components/text';
import { openNotice } from '@/features/notices/open-notice';
import { PushSetting } from '@/features/notices/push-setting';
import { useMarkNoticesRead, useNotices } from '@/features/notices/use-notices';
import { useAuth } from '@/lib/auth';
import { fmtShort } from '@/lib/dates';
import { colors, fonts, radius, space } from '@/theme';

/** Día en Ecuador de un instante ('YYYY-MM-DD'). */
function dayOf(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date(iso));
}

export default function NoticesScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const userId = session!.user.id;
  const notices = useNotices(userId);
  const markRead = useMarkNoticesRead(userId);

  // Los que eran nuevos al entrar siguen resaltados mientras está en la pantalla.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const rows = notices.data;
  useFocusEffect(
    useCallback(() => {
      const unread = rows?.filter((n) => !n.read_at).map((n) => n.id) ?? [];
      if (unread.length === 0) return;
      setFresh((prev) => new Set([...prev, ...unread]));
      void markRead();
    }, [rows, markRead])
  );

  return (
    <Screen onRefresh={() => notices.refetch()} refreshing={notices.isRefetching}>
      <PushSetting />

      {notices.isPending ? (
        <ActivityIndicator color={colors.accent} style={styles.loading} />
      ) : notices.isError ? (
        <View style={styles.gap}>
          <Notice message="No pudimos cargar tus avisos. Revisa tu conexión." />
          <Button label="Reintentar" variant="secondary" onPress={() => notices.refetch()} />
        </View>
      ) : notices.data.length === 0 ? (
        <Body dim center>
          Aquí verás los avisos de tu membresía, tus pagos y los retos.
        </Body>
      ) : (
        notices.data.map((n) => (
          <Pressable
            key={n.id}
            onPress={() => openNotice(router, n.screen)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, fresh.has(n.id) && styles.fresh, pressed && { opacity: 0.7 }]}>
            <View style={styles.head}>
              <Text style={styles.title}>{n.title}</Text>
              <Text style={styles.date}>{fmtShort(dayOf(n.created_at))}</Text>
            </View>
            <Text style={styles.body}>{n.body}</Text>
          </Pressable>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { marginTop: space.xxl },
  gap: { gap: space.md },
  row: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    padding: space.lg,
    gap: space.xs,
  },
  fresh: { borderColor: colors.accent },
  head: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  title: { flexShrink: 1, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.fg },
  date: { fontFamily: fonts.body, fontSize: 13, color: colors.fgDim },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.fgDim },
});

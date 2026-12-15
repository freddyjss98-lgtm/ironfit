// Sub-pestaña "WODs": mis resultados registrados.

import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/card';
import { fmtWeekdayLong } from '@/lib/dates';
import { isLocalId } from '@/lib/offline/outbox';
import { colors, fonts, space } from '@/theme';

import { fmtDuration } from '@/features/clase/clase';
import { useClassHistory } from '@/features/clase/use-clase';

import { fmtScore, SCORE_LABELS } from './score';
import { useWodHistory } from './use-wod';

export function WodHistoryTab({ memberId }: { memberId: string }) {
  const router = useRouter();
  const history = useWodHistory(memberId);
  const classes = useClassHistory(memberId);

  if (history.isPending) return <ActivityIndicator color={colors.accent} />;
  const rows = history.data ?? [];

  if (rows.length === 0) {
    return (
      <Card>
        <Text style={styles.empty}>
          Aún no registras ningún WOD. En la pestaña Entrenar, debajo de la planificación del día, toca “Registrar mi
          resultado”.
        </Text>
      </Card>
    );
  }

  return (
    <>
      <Text style={styles.intro}>{rows.length} WOD{rows.length !== 1 ? 's' : ''} registrados</Text>
      <Card style={styles.list}>
        {rows.map((r, i) => (
          <Pressable
            key={r.id}
            onPress={() => router.push({ pathname: '/wod/registrar', params: { date: r.workout_date } })}
            style={[styles.row, i > 0 && styles.rowBorder]}>
            <View style={styles.flex}>
              <Text style={styles.date}>{fmtWeekdayLong(r.workout_date)}</Text>
              <Text style={styles.small}>
                {SCORE_LABELS[r.score_type]} · {r.rx ? 'Rx' : 'Escalado'}
                {r.notes ? ` · ${r.notes}` : ''}
                {isLocalId(r.id) ? ' · ⏳ sin enviar' : ''}
              </Text>
              {(() => {
                const c = classes.data?.get(r.workout_date);
                if (!c) return null;
                return (
                  <Text style={styles.clase}>
                    ⏱ {fmtDuration(c.duration_seconds)}
                    {c.avg_hr != null ? ` · ♥ ${c.avg_hr}` : ''}
                    {c.kcal != null ? ` · ${c.kcal} kcal` : ''}
                  </Text>
                );
              })()}
            </View>
            <Text style={styles.score}>{fmtScore(r)}</Text>
            <Pressable
              onPress={() => router.push({ pathname: '/wod/compartir', params: { date: r.workout_date } })}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Compartir este WOD">
              <Text style={styles.share}>↗</Text>
            </Pressable>
          </Pressable>
        ))}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { fontFamily: fonts.body, fontSize: 14, color: colors.fgDim },
  empty: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.fgDim },
  list: { padding: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: 'rgba(36,36,36,0.6)' },
  date: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.fg },
  small: { fontFamily: fonts.body, fontSize: 12, color: colors.fgMute, marginTop: 2 },
  clase: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.fgDim, marginTop: 2 },
  score: { fontFamily: fonts.display, fontSize: 18, color: colors.accent },
  share: { fontSize: 20, color: colors.fgDim, paddingLeft: space.xs },
});

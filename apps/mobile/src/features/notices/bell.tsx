import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/theme';

import { useUnreadCount } from './use-notices';

export function Bell({ userId }: { userId: string }) {
  const router = useRouter();
  const unread = useUnreadCount(userId);
  return (
    <Pressable
      onPress={() => router.push('/avisos')}
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? `Avisos, ${unread} sin leer` : 'Avisos'}
      style={({ pressed }) => [styles.bell, pressed && { opacity: 0.7 }]}>
      <Ionicons name={unread > 0 ? 'notifications' : 'notifications-outline'} size={26} color={colors.fg} />
      {unread > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 9 ? '9+' : unread}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.bodySemi, fontSize: 11, lineHeight: 14, color: '#fff' },
});

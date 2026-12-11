// Los avisos del gimnasio (la campana): los mismos que llegan como push,
// guardados para quien no los tenga activados o se los haya perdido.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { supabase } from '@/lib/supabase';

export type NoticeRow = {
  id: string;
  title: string;
  body: string;
  screen: string | null;
  created_at: string;
  read_at: string | null;
};

export const noticesKey = (userId: string) => ['notices', userId] as const;

export function useNotices(userId: string) {
  return useQuery({
    queryKey: noticesKey(userId),
    retry: false,
    queryFn: async (): Promise<NoticeRow[]> => {
      const { data, error } = await supabase
        .from('notifications')
        .select('id, title, body, screen, created_at, read_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) {
        // PGRST205: la base todavía no tiene la tabla.
        if (error.code === 'PGRST205') return [];
        throw error;
      }
      return data as NoticeRow[];
    },
  });
}

/** Cuántos avisos no ha visto (0 mientras no se sepa). */
export function useUnreadCount(userId: string): number {
  return useNotices(userId).data?.filter((n) => !n.read_at).length ?? 0;
}

export function useMarkNoticesRead(userId: string) {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    const { error } = await supabase.rpc('mark_my_notifications_read');
    if (error) return; // quedan como nuevos; se reintenta la próxima vez
    const now = new Date().toISOString();
    queryClient.setQueryData<NoticeRow[]>(noticesKey(userId), (rows) =>
      rows?.map((n) => (n.read_at ? n : { ...n, read_at: now }))
    );
  }, [queryClient, userId]);
}

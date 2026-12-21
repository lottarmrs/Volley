import { useEffect, useRef } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';

export function useChampionshipRealtime(
  championshipCloudId: string | null,
  onChange: () => void,
): void {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !championshipCloudId) return;
    const notify = () => latest.current();
    const channel = supabase
      .channel(`liga:${championshipCloudId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'championships',
          filter: `id=eq.${championshipCloudId}`,
        },
        notify,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'championship_teams',
          filter: `championship_id=eq.${championshipCloudId}`,
        },
        notify,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'championship_rounds',
          filter: `championship_id=eq.${championshipCloudId}`,
        },
        notify,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'championship_requests',
          filter: `championship_id=eq.${championshipCloudId}`,
        },
        notify,
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [championshipCloudId]);
}

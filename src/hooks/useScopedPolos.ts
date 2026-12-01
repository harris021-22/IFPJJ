import { useEffect, useState } from 'react';
import { getPolosByIds, listPolos } from '../services/polos';
import type { Polo, UserProfile } from '../types/models';

export function useScopedPolos(userProfile: UserProfile | null) {
  const [polos, setPolos] = useState<Polo[]>([]);
  const [selectedPoloId, setSelectedPoloId] = useState<string>('');
  const [loadingPolos, setLoadingPolos] = useState(true);

  useEffect(() => {
    if (!userProfile) return;
    let active = true;
    setLoadingPolos(true);

    const fetcher =
      userProfile.role === 'admin' || userProfile.role === 'developer'
        ? listPolos()
        : getPolosByIds(userProfile.poloIds);

    fetcher
      .then((list) => {
        if (!active) return;
        setPolos(list);
        if (list.length > 0 && !list.some((p) => p.id === selectedPoloId)) {
          setSelectedPoloId(list[0].id);
        }
      })
      .finally(() => {
        if (active) setLoadingPolos(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.uid, userProfile?.role, userProfile?.poloIds.join(',')]);

  const selectedPolo = polos.find((p) => p.id === selectedPoloId) ?? null;

  return {
    polos,
    selectedPoloId,
    setSelectedPoloId,
    selectedPolo,
    loadingPolos,
  };
}

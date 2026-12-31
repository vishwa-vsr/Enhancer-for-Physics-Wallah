import { useEffect, useState } from 'preact/hooks';
import { isAndroid, onPlatformDetected } from '@shared/platform';

/** Reactive hook returning whether the extension is running on Android (incl. Desktop site mode). */
export function useIsAndroid(): boolean {
  const [android, setAndroid] = useState<boolean>(() => isAndroid());

  useEffect(() => {
    setAndroid(isAndroid());
    return onPlatformDetected(setAndroid);
  }, []);

  return android;
}

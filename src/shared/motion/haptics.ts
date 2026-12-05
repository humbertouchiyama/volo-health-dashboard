import { requireOptionalNativeModule } from 'expo';
import { AndroidHaptics, performAndroidHapticsAsync, selectionAsync } from 'expo-haptics';
import { Platform } from 'react-native';

// Silent without ExpoHaptics; Android avoids Vibrator (VIBRATE is blocked) (u1 spec Design 5).
function fire(android: AndroidHaptics) {
  try {
    if (requireOptionalNativeModule('ExpoHaptics') == null) return;
    let promise: Promise<void>;
    if (Platform.OS === 'android') promise = performAndroidHapticsAsync(android);
    else if (Platform.OS === 'ios') promise = selectionAsync();
    else return;
    void promise.catch(() => {});
  } catch {
    // A failed lookup or call stays silent (u1 spec AC 8).
  }
}

export const haptics = {
  tab: () => fire(AndroidHaptics.Virtual_Key),
  marker: () => fire(AndroidHaptics.Clock_Tick),
};

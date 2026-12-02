import { PushNotifications } from '@capacitor/push-notifications';
import { apiRequest, isNativeCapacitor } from './api';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  if (isNativeCapacitor()) return true;
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

let nativeListenersRegistered = false;

export async function registerNativePushNotifications(
  onNavigate?: (path: string) => void,
): Promise<string | null> {
  if (!isNativeCapacitor()) return null;

  try {
    await PushNotifications.createChannel({
      id: 'vitaltrack_reminders',
      name: 'Habit & Meal Reminders',
      description: 'Daily reminders for meals, protein intake, and exercise',
      importance: 5,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // Channel creation only applies on Android 8+
  }

  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === 'prompt') {
    perm = await PushNotifications.requestPermissions();
  }
  if (perm.receive !== 'granted') {
    throw new Error('Android notification permission was denied.');
  }

  return await new Promise<string>((resolve, reject) => {
    if (!nativeListenersRegistered) {
      nativeListenersRegistered = true;

      PushNotifications.addListener('registration', async (token) => {
        try {
          await apiRequest('/api/notifications/fcm/register', {
            method: 'POST',
            body: JSON.stringify({
              token: token.value,
              platform: 'android',
              deviceName: navigator.userAgent.slice(0, 100),
            }),
          });
          resolve(token.value);
        } catch (err) {
          reject(err);
        }
      });

      PushNotifications.addListener('registrationError', (err) => {
        reject(new Error(err.error || 'FCM registration failed.'));
      });

      PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const url = action.notification.data?.url;
        if (typeof url === 'string' && url.startsWith('/') && onNavigate) {
          onNavigate(url);
        }
      });
    }

    PushNotifications.register().catch(reject);
  });
}

export async function subscribeToPush(vapidPublicKey: string): Promise<PushSubscription | string | null> {
  if (isNativeCapacitor()) {
    return registerNativePushNotifications();
  }

  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported in this browser.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notification permission was blocked. Please enable it in your browser site settings.'
        : 'Notification permission was dismissed.',
    );
  }

  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
    });
  }

  const json = subscription.toJSON();
  await apiRequest('/api/notifications/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: json.keys,
    }),
  });

  return subscription;
}

export async function unsubscribeFromPush(): Promise<void> {
  if (isNativeCapacitor()) {
    await apiRequest('/api/notifications/fcm/register', {
      method: 'DELETE',
      body: JSON.stringify({}),
    });
    return;
  }

  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe();
    await apiRequest('/api/notifications/subscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
    });
  }
}

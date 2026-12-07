export type PushNotificationMessage = {
  notificationId: string;
  category: string;
  eventType: string;
  title: string;
  body: string;
  data?: Record<string, string>;
};

export type PushDeviceSendOutcome =
  | { status: "DELIVERED"; providerMessageId?: string }
  | { status: "INVALID_TOKEN"; error: string }
  | { status: "TRANSIENT_FAILURE"; error: string };

export interface PushNotificationProvider {
  readonly name: string;
  readonly isConfigured: boolean;
  readonly unconfiguredReason?: string;
  sendToDevice(
    token: string,
    platform: string,
    message: PushNotificationMessage,
  ): Promise<PushDeviceSendOutcome>;
}

const MISSING_FCM_REASON =
  "FCM push delivery is not configured: firebase-admin SDK is not installed and FCM credentials (FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY or GOOGLE_APPLICATION_CREDENTIALS) are absent.";

/**
 * Default FCM provider adapter when neither Firebase Admin SDK nor FCM service-account
 * credentials are configured in the environment. Never fabricates successful push delivery.
 */
export const createUnconfiguredFcmPushProvider = (
  reason = MISSING_FCM_REASON,
): PushNotificationProvider => ({
  name: "fcm",
  isConfigured: false,
  unconfiguredReason: reason,
  async sendToDevice() {
    return {
      status: "TRANSIENT_FAILURE",
      error: reason,
    };
  },
});

/**
 * Resolves the active push notification provider from environment settings.
 * Reports unconfigured cleanly unless both runtime SDK and credentials are present.
 */
export const createDefaultPushProvider = (
  env: Record<string, string | undefined> = process.env,
): PushNotificationProvider => {
  const hasExplicitFcmEnv = Boolean(
    env.FCM_PROJECT_ID?.trim() &&
      env.FCM_CLIENT_EMAIL?.trim() &&
      env.FCM_PRIVATE_KEY?.trim(),
  );
  const hasGoogleCredentials = Boolean(env.GOOGLE_APPLICATION_CREDENTIALS?.trim());

  if (!hasExplicitFcmEnv && !hasGoogleCredentials) {
    return createUnconfiguredFcmPushProvider();
  }

  return createUnconfiguredFcmPushProvider(
    "FCM credentials env detected, but firebase-admin / FCM HTTP v1 transport dependency is not installed in backend/package.json.",
  );
};

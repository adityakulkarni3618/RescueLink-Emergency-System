import * as Location from 'expo-location';

export type GPSStatus = 'LIVE' | 'STALE' | 'UNAVAILABLE';

export interface GPSCoordinates {
  latitude: number;
  longitude: number;
  speedKmh: number;
  heading: number | null;
  accuracy: number | null;
  timestamp: number;
}

export interface GPSPermissionResult {
  servicesEnabled: boolean;
  foregroundGranted: boolean;
  backgroundGranted: boolean;
  canAskAgainForeground: boolean;
  canAskAgainBackground: boolean;
  message: string;
}

export const GPS_STALE_THRESHOLD_MS = 15000;

export function evaluateGPSStatus(
  coords: GPSCoordinates | null,
  permissionGranted: boolean,
  servicesEnabled: boolean,
  nowMs: number = Date.now()
): GPSStatus {
  if (!servicesEnabled || !permissionGranted || !coords) {
    return 'UNAVAILABLE';
  }
  const ageMs = nowMs - coords.timestamp;
  if (!Number.isFinite(ageMs) || ageMs > GPS_STALE_THRESHOLD_MS) {
    return 'STALE';
  }
  return 'LIVE';
}

export function formatLocationObject(loc: Location.LocationObject): GPSCoordinates {
  const { latitude, longitude, speed, heading, accuracy } = loc.coords;
  return {
    latitude,
    longitude,
    speedKmh: speed && speed > 0 ? Math.round(speed * 3.6) : 0,
    heading: heading ?? null,
    accuracy: accuracy !== null && accuracy !== undefined ? Math.round(accuracy) : null,
    timestamp: loc.timestamp || Date.now()
  };
}

export async function requestParamedicLocationPermissions(): Promise<GPSPermissionResult> {
  const servicesEnabled = await Location.hasServicesEnabledAsync();
  if (!servicesEnabled) {
    return {
      servicesEnabled: false,
      foregroundGranted: false,
      backgroundGranted: false,
      canAskAgainForeground: true,
      canAskAgainBackground: true,
      message: 'Device GPS / Location Services are turned off. Enable Location in device settings to stream coordinates.'
    };
  }

  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    return {
      servicesEnabled: true,
      foregroundGranted: false,
      backgroundGranted: false,
      canAskAgainForeground: fg.canAskAgain ?? true,
      canAskAgainBackground: false,
      message: 'Foreground location permission denied. Coordinates are UNAVAILABLE and will not be fabricated.'
    };
  }

  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') {
    return {
      servicesEnabled: true,
      foregroundGranted: true,
      backgroundGranted: false,
      canAskAgainForeground: fg.canAskAgain ?? true,
      canAskAgainBackground: bg.canAskAgain ?? true,
      message: 'Background GPS permission ("Allow all the time") not granted. Streaming works only while RescueLink is on screen.'
    };
  }

  return {
    servicesEnabled: true,
    foregroundGranted: true,
    backgroundGranted: true,
    canAskAgainForeground: true,
    canAskAgainBackground: true,
    message: 'Foreground and background GPS telemetry permissions active.'
  };
}

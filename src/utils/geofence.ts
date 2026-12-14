import { auth } from '../firebase';
import type { GeofenceVerificationResult } from '../types';

export interface DeviceCoordinates {
  lat: number;
  lng: number;
  accuracy: number;
}

export function getDeviceCoordinates(): Promise<DeviceCoordinates> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location services are not supported by this browser or device.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Location permission was denied. Please allow GPS access so we can verify you are inside MANUU Girls Hostel.'
            )
          );
          return;
        }
        if (err.code === err.POSITION_UNAVAILABLE) {
          reject(
            new Error(
              'GPS position is unavailable. Turn on device Location / GPS and move near a window.'
            )
          );
          return;
        }
        reject(
          new Error(
            'Location check timed out. Enable High-Accuracy GPS on your phone and try again.'
          )
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  });
}

export async function verifyInsideHostel(
  purpose: 'complaint' | 'attendance'
): Promise<GeofenceVerificationResult> {
  const coords = await getDeviceCoordinates();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your verified account first.');
  }

  const idToken = await currentUser.getIdToken();
  const resp = await fetch('/api/geofence/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      lat: coords.lat,
      lng: coords.lng,
      accuracy: coords.accuracy,
      purpose,
    }),
  });

  const data = (await resp.json()) as GeofenceVerificationResult;
  if (!resp.ok || !data.verified) {
    return {
      ...data,
      verified: false,
      error: data.error || 'Could not verify hostel perimeter location.',
    };
  }

  return data;
}

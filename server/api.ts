import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { Express, Request, Response, NextFunction } from 'express';

interface FirebaseConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

interface AuthenticatedRequest extends Request {
  user?: VerifiedUser;
  idToken?: string;
}

export interface HostelPerimeter {
  hostelName: string;
  campusAddress: string;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  strictGeofenceOnly: boolean;
}

export const DEFAULT_PERIMETER: HostelPerimeter = {
  hostelName: 'MANUU Girls Hostel (Qurratul Ain & Gulzar)',
  campusAddress: 'Maulana Azad National Urdu University, Gachibowli, Hyderabad 500032',
  centerLat: 17.42676,
  centerLng: 78.36025,
  radiusMeters: 350,
  maxAccuracyMeters: 150,
  strictGeofenceOnly: true,
};

const GEOFENCE_SECRET = process.env.GEOFENCE_SECRET || crypto.randomBytes(32).toString('hex');

function loadFirebaseConfig(): FirebaseConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(import.meta.dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const cfgPath of candidates) {
    if (fs.existsSync(cfgPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseConfig>;
        return {
          projectId: process.env.FIREBASE_PROJECT_ID || raw.projectId || '',
          firestoreDatabaseId:
            process.env.FIRESTORE_DATABASE_ID || raw.firestoreDatabaseId || '(default)',
        };
      } catch {
        // Continue to next candidate or env fallback
      }
    }
  }
  return {
    projectId: process.env.FIREBASE_PROJECT_ID || '',
    firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || '(default)',
  };
}

const firebaseConfig = loadFirebaseConfig();

// Cache Google public X.509 certificates for verifying Firebase Auth ID tokens
let certCache: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certCache.expiresAt && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase token verification certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await resp.json()) as Record<string, string>;
  certCache = { certs, expiresAt: now + maxAgeMs };
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token header');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = base64UrlDecode(sigB64);
  if (!verifier.verify(cert, sigBuf)) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (!payload.sub) {
    throw new Error('Missing subject');
  }
  if (firebaseConfig.projectId) {
    if (payload.aud !== firebaseConfig.projectId) {
      throw new Error('Invalid token audience');
    }
    if (payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`) {
      throw new Error('Invalid token issuer');
    }
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new Error('Verified email required');
  }

  return {
    uid: payload.sub,
    email: payload.email,
    emailVerified: true,
    name: payload.name,
  };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token || token.length > 4096) {
      res.status(401).json({ error: 'Invalid authorization header' });
      return;
    }
    const user = await verifyFirebaseIdToken(token);
    req.user = user;
    req.idToken = token;
    next();
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
  }
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

interface FirestoreValue {
  stringValue?: string;
  doubleValue?: number;
  integerValue?: string;
  booleanValue?: boolean;
}

function readNum(val?: FirestoreValue): number | undefined {
  if (!val) return undefined;
  if (typeof val.doubleValue === 'number') return val.doubleValue;
  if (typeof val.integerValue === 'string') return Number(val.integerValue);
  return undefined;
}

async function fetchLiveHostelPerimeter(idToken: string): Promise<HostelPerimeter> {
  if (!firebaseConfig.projectId) {
    return DEFAULT_PERIMETER;
  }
  try {
    const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${dbId}/documents/settings/hostelConfig`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) {
      return DEFAULT_PERIMETER;
    }
    const doc = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
    const f = doc.fields;
    if (!f) return DEFAULT_PERIMETER;
    return {
      hostelName: f.hostelName?.stringValue || DEFAULT_PERIMETER.hostelName,
      campusAddress: f.campusAddress?.stringValue || DEFAULT_PERIMETER.campusAddress,
      centerLat: readNum(f.centerLat) ?? DEFAULT_PERIMETER.centerLat,
      centerLng: readNum(f.centerLng) ?? DEFAULT_PERIMETER.centerLng,
      radiusMeters: readNum(f.radiusMeters) ?? DEFAULT_PERIMETER.radiusMeters,
      maxAccuracyMeters: readNum(f.maxAccuracyMeters) ?? DEFAULT_PERIMETER.maxAccuracyMeters,
      strictGeofenceOnly: f.strictGeofenceOnly?.booleanValue ?? DEFAULT_PERIMETER.strictGeofenceOnly,
    };
  } catch {
    return DEFAULT_PERIMETER;
  }
}

function signGeofenceToken(payload: {
  uid: string;
  purpose: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  expiresAt: number;
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', GEOFENCE_SECRET).update(encoded).digest('hex');
  return `${encoded}.${sig}`;
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'manuu-girls-hostel-backend',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/hostel/perimeter', (_req, res) => {
    res.json(DEFAULT_PERIMETER);
  });

  // Strict Inside-Hostel Geofence Verification Endpoint
  app.post('/api/geofence/verify', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const body = req.body as {
        lat?: unknown;
        lng?: unknown;
        accuracy?: unknown;
        purpose?: unknown;
      };

      const lat = typeof body.lat === 'number' ? body.lat : Number.NaN;
      const lng = typeof body.lng === 'number' ? body.lng : Number.NaN;
      const accuracy = typeof body.accuracy === 'number' ? body.accuracy : 9999;
      const purpose = body.purpose === 'attendance' ? 'attendance' : 'complaint';

      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        res.status(400).json({
          verified: false,
          error: 'Valid GPS latitude and longitude are required.',
        });
        return;
      }

      const perimeter = await fetchLiveHostelPerimeter(req.idToken || '');
      const distanceMeters = haversineMeters(lat, lng, perimeter.centerLat, perimeter.centerLng);

      if (!Number.isFinite(accuracy) || accuracy > perimeter.maxAccuracyMeters) {
        res.status(400).json({
          verified: false,
          insideHostel: false,
          distanceMeters,
          radiusMeters: perimeter.radiusMeters,
          accuracyMeters: Math.round(accuracy),
          maxAccuracyMeters: perimeter.maxAccuracyMeters,
          error: `GPS accuracy is ±${Math.round(accuracy)}m (limit ±${perimeter.maxAccuracyMeters}m). Turn on High-Accuracy Location on your device and try again near a hostel window or courtyard.`,
        });
        return;
      }

      if (distanceMeters > perimeter.radiusMeters) {
        res.status(403).json({
          verified: false,
          insideHostel: false,
          distanceMeters,
          radiusMeters: perimeter.radiusMeters,
          hostelName: perimeter.hostelName,
          error: `Access blocked outside hostel: You are ${distanceMeters}m away from ${perimeter.hostelName} (allowed perimeter: ${perimeter.radiusMeters}m). Only students physically inside the hostel can submit ${purpose === 'complaint' ? 'complaints' : 'attendance'}.`,
        });
        return;
      }

      const expiresAt = Date.now() + 15 * 60 * 1000;
      const geofenceToken = signGeofenceToken({
        uid: req.user!.uid,
        purpose,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        distanceMeters,
        expiresAt,
      });

      res.json({
        verified: true,
        insideHostel: true,
        distanceMeters,
        radiusMeters: perimeter.radiusMeters,
        verifiedLat: Number(lat.toFixed(6)),
        verifiedLng: Number(lng.toFixed(6)),
        verificationMethod: 'gps-geofence',
        geofenceToken,
        verifiedAt: new Date().toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        verified: false,
        error: err instanceof Error ? err.message : 'Geofence verification error',
      });
    }
  });

  // Google Play Store Trusted Web Activity (TWA) Digital Asset Links endpoint
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const packageName = process.env.ANDROID_PACKAGE_NAME || 'edu.manuu.girlshostel.twa';
    const sha256 =
      process.env.ANDROID_SHA256_FINGERPRINT ||
      '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00';
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: [sha256],
        },
      },
    ]);
  });

  return app;
}

import { supabase } from './supabase';
import { logFleetActivity } from './fleet';

export type FileCategory =
  | 'license'
  | 'passport'
  | 'yard_front'
  | 'yard_back'
  | 'yard_left'
  | 'yard_right'
  | 'picked'
  | 'border'
  | 'delivery'
  | 'pod'
  | 'receipt'
  | 'chat';

export interface TripFileRow {
  id: string;
  trip_id: string | null;
  driver_id: string;
  category: FileCategory;
  storage_path: string;
  file_type: 'image' | 'video' | 'pdf';
  uploaded_at: string;
}

/**
 * Compresses image files on the client before upload (max 1600px, 78% JPEG quality)
 */
export async function compressImageFile(file: File): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) return file;

  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(file);

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
            type: 'image/jpeg',
          });
          resolve(compressed.size < file.size ? compressed : file);
        },
        'image/jpeg',
        0.78
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };

    img.src = url;
  });
}

/**
 * Compresses large phone videos on the client when browser supports MediaRecorder + captureStream
 */
export async function compressVideoFile(file: File): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('video/')) return file;
  // Skip compression if already under 12 MB
  if (file.size <= 12 * 1024 * 1024) return file;
  if (typeof MediaRecorder === 'undefined') return file;

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    video.src = url;
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
      const streamFn = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream;
      if (!streamFn) {
        URL.revokeObjectURL(url);
        return resolve(file);
      }

      try {
        const stream = streamFn.call(video);
        const recorder = new MediaRecorder(stream, {
          mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm',
          videoBitsPerSecond: 1_200_000, // 1.2 Mbps mobile-friendly bitrate
        });

        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = () => {
          URL.revokeObjectURL(url);
          const blob = new Blob(chunks, { type: 'video/webm' });
          const out = new File([blob], file.name.replace(/\.[^.]+$/, '.webm'), { type: 'video/webm' });
          resolve(out.size < file.size ? out : file);
        };

        recorder.start();
        video.play();
        video.onended = () => recorder.stop();
      } catch {
        URL.revokeObjectURL(url);
        resolve(file);
      }
    };

    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
  });
}

export async function uploadPrivateFile(params: {
  driverId: string;
  tripId?: string | null;
  category: FileCategory;
  rawFile: File;
}): Promise<TripFileRow> {
  let fileToUpload = params.rawFile;
  let fileType: 'image' | 'video' | 'pdf' = 'pdf';

  if (fileToUpload.type.startsWith('image/')) {
    fileType = 'image';
    fileToUpload = await compressImageFile(fileToUpload);
  } else if (fileToUpload.type.startsWith('video/')) {
    fileType = 'video';
    fileToUpload = await compressVideoFile(fileToUpload);
  }

  const ext = fileToUpload.name.split('.').pop() || 'bin';
  const folder = params.tripId ?? 'profile-docs';
  const storagePath = `${params.driverId}/${folder}/${params.category}_${Date.now()}.${ext}`;

  const { error: uploadErr } = await supabase.storage
    .from('highwayx-files')
    .upload(storagePath, fileToUpload, { upsert: false });

  if (uploadErr) throw uploadErr;

  const { data: row, error: dbErr } = await supabase
    .from('trip_files')
    .insert({
      trip_id: params.tripId ?? null,
      driver_id: params.driverId,
      category: params.category,
      storage_path: storagePath,
      file_type: fileType,
    })
    .select()
    .single();

  if (dbErr || !row) throw dbErr ?? new Error('Failed to save file metadata');

  await logFleetActivity(params.driverId, 'FILE_UPLOADED', 'file', row.id, {
    category: params.category,
    trip_id: params.tripId ?? null,
  });

  // Requirement #5: Uploading POD sets the trip to Complete
  if (params.category === 'pod' && params.tripId) {
    const { error: completeErr } = await supabase
      .from('trips')
      .update({ status: 'complete', finish_date: new Date().toISOString() })
      .eq('id', params.tripId);

    if (completeErr) throw completeErr;
    await logFleetActivity(params.driverId, 'TRIP_COMPLETED', 'trip', params.tripId, {
      via: 'POD_UPLOAD',
    });
  }

  return row as TripFileRow;
}

export async function getSignedFileUrl(storagePath: string, expiresInSeconds = 3600): Promise<string> {
  const { data, error } = await supabase.storage
    .from('highwayx-files')
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw error ?? new Error('Unable to generate signed link');
  }
  return data.signedUrl;
}

export async function fetchFilesForScope(filter?: {
  driverId?: string;
  tripId?: string;
}): Promise<TripFileRow[]> {
  let query = supabase.from('trip_files').select('*').order('uploaded_at', { ascending: false });
  if (filter?.driverId) query = query.eq('driver_id', filter.driverId);
  if (filter?.tripId) query = query.eq('trip_id', filter.tripId);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as TripFileRow[];
}

export async function confirmLoadForDriver(driverId: string, tripId: string) {
  const { error } = await supabase
    .from('trip_drivers')
    .update({ load_confirmed: true })
    .eq('trip_id', tripId)
    .eq('driver_id', driverId);

  if (error) throw error;

  await supabase
    .from('trips')
    .update({ status: 'confirmed' })
    .eq('id', tripId)
    .eq('status', 'assigned');

  await logFleetActivity(driverId, 'LOAD_CONFIRMED', 'trip', tripId);
}

/**
 * Requirement #3: Checks Load Confirmed + Required Profile Docs (license & passport) + 4 Yard Photos
 */
export function evaluateStartTripReadiness(params: {
  loadConfirmed: boolean;
  driverProfileFiles: TripFileRow[];
  tripFiles: TripFileRow[];
}) {
  const hasLicense = params.driverProfileFiles.some((f) => f.category === 'license');
  const hasPassport = params.driverProfileFiles.some((f) => f.category === 'passport');
  const yardCount = params.tripFiles.filter((f) => f.category.startsWith('yard_')).length;

  return {
    loadConfirmed: params.loadConfirmed,
    hasRequiredDocs: hasLicense && hasPassport,
    hasLicense,
    hasPassport,
    yardCount,
    canStart: params.loadConfirmed && hasLicense && hasPassport && yardCount >= 4,
  };
}

export async function startTripForDriver(driverId: string, tripId: string) {
  const { error } = await supabase
    .from('trips')
    .update({ status: 'active' })
    .eq('id', tripId);

  if (error) throw error;
  await logFleetActivity(driverId, 'TRIP_STARTED', 'trip', tripId);
}

/**
 * Requirement #7: Admin-only delete in Photo Bank
 */
export async function deleteTripFileAsAdmin(adminId: string, file: TripFileRow) {
  const { error: storageErr } = await supabase.storage
    .from('highwayx-files')
    .remove([file.storage_path]);

  if (storageErr) throw storageErr;

  const { error: dbErr } = await supabase.from('trip_files').delete().eq('id', file.id);
  if (dbErr) throw dbErr;

  await logFleetActivity(adminId, 'PHOTO_DELETED', 'file', file.id, {
    category: file.category,
    storage_path: file.storage_path,
  });
}

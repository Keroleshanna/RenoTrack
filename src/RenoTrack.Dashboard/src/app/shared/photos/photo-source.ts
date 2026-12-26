import { Observable } from 'rxjs';

import { InspectionPhotoDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';

/**
 * Where a gallery's photos come from and where new ones go: the photos of a visit or of a notebook. The
 * gallery, the viewer and the upload know nothing else about either.
 */
export interface PhotoSource {
  /** The photos, oldest first. */
  list(): Observable<readonly InspectionPhotoDto[]>;
  file(photoId: number): Observable<Blob>;
  thumbnail(photoId: number): Observable<Blob>;
  upload(file: File, caption: string | null): Observable<unknown>;
}

export function inspectionPhotos(api: RenoTrackApi, inspectionId: number): PhotoSource {
  return {
    list: () => api.inspectionPhotos(inspectionId),
    file: (photoId) => api.inspectionPhotoFile(inspectionId, photoId),
    thumbnail: (photoId) => api.inspectionPhotoThumbnail(inspectionId, photoId),
    upload: (file, caption) => api.uploadInspectionPhoto(inspectionId, file, caption),
  };
}

export function notebookPhotos(api: RenoTrackApi, leadId: number): PhotoSource {
  return {
    list: () => api.notebookPhotos(leadId),
    file: (photoId) => api.notebookPhoto(leadId, photoId, 'file'),
    thumbnail: (photoId) => api.notebookPhoto(leadId, photoId, 'thumbnail'),
    upload: (file, caption) => api.uploadNotebookPhoto(leadId, file, caption),
  };
}

import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { getPublicImageUrl, uploadUserImage } from '../services/storageService';
import { validateImageFile } from '../utils/validation';

interface ImageUploadFieldProps {
  label: string;
  userId: string;
  currentPath: string | null;
  onUploaded: (newPath: string | null) => void;
  helperText?: string;
}

export function ImageUploadField({
  label,
  userId,
  currentPath,
  onUploaded,
  helperText = 'JPEG, JPG, PNG, or WebP up to 5 MB.',
}: ImageUploadFieldProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savedPublicUrl = getPublicImageUrl(currentPath);
  const displayUrl = previewUrl ?? savedPublicUrl;

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const performUpload = async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const result = await uploadUserImage(userId, file);
      onUploaded(result.path);
      setSelectedFile(null);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Upload failed. Your existing image remains unchanged.'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validation = validateImageFile(file);
    if (!validation.valid) {
      setError(validation.error ?? 'Invalid image file.');
      e.target.value = '';
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);
    setSelectedFile(file);
    await performUpload(file);
    e.target.value = '';
  };

  const handleRetry = () => {
    if (selectedFile) {
      void performUpload(selectedFile);
    }
  };

  const handleRemove = () => {
    setError(null);
    setSelectedFile(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    onUploaded(null);
  };

  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-semibold text-[#0F172A]">
        {label}
      </label>
      <p className="mt-0.5 text-xs text-slate-600">{helperText}</p>

      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
          {displayUrl ? (
            <img
              src={displayUrl}
              alt={label}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              <ImagePlus className="h-7 w-7" aria-hidden="true" />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            id={inputId}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            onChange={handleFileSelect}
            className="sr-only"
            disabled={uploading}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
          >
            <Upload className="h-4 w-4 text-[#1D4ED8]" aria-hidden="true" />
            {uploading ? 'Uploading...' : currentPath ? 'Replace Photo' : 'Upload Photo'}
          </button>

          {currentPath && !uploading && (
            <button
              type="button"
              onClick={handleRemove}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Remove
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <span>{error}</span>
          {selectedFile && !uploading && (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex items-center gap-1 font-semibold underline hover:no-underline"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry upload
            </button>
          )}
        </div>
      )}
    </div>
  );
}

import { LibraryFormat } from "./codec";

export interface FileSystemHandlePermissionDescriptor {
  mode?: "read" | "readwrite";
}

export interface ExtendedFileSystemFileHandle extends FileSystemFileHandle {
  queryPermission?: (
    descriptor?: FileSystemHandlePermissionDescriptor,
  ) => Promise<PermissionState>;
  requestPermission?: (
    descriptor?: FileSystemHandlePermissionDescriptor,
  ) => Promise<PermissionState>;
}

interface OpenFilePickerOptions {
  multiple?: boolean;
  excludeAcceptAllOption?: boolean;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

interface SaveFilePickerOptions {
  suggestedName?: string;
  excludeAcceptAllOption?: boolean;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

type WindowWithPickers = Window & {
  showOpenFilePicker?: (
    options?: OpenFilePickerOptions,
  ) => Promise<ExtendedFileSystemFileHandle[]>;
  showSaveFilePicker?: (
    options?: SaveFilePickerOptions,
  ) => Promise<ExtendedFileSystemFileHandle>;
};

const LIBRARY_FILE_TYPES = [
  {
    description: "Wound Up Album Library (YAML / JSON)",
    accept: {
      "text/yaml": [".yaml", ".yml"],
      "application/json": [".json"],
    },
  },
];

export function isFileSystemAccessSupported(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as WindowWithPickers;
  return (
    typeof w.showOpenFilePicker === "function" &&
    typeof w.showSaveFilePicker === "function"
  );
}

export function inferFormatFromFileName(fileName: string): LibraryFormat {
  return fileName.toLowerCase().endsWith(".json") ? "json" : "yaml";
}

export async function pickExistingLibraryFile(): Promise<ExtendedFileSystemFileHandle> {
  const w = window as WindowWithPickers;
  if (!w.showOpenFilePicker) {
    throw new Error("File System Access API is not supported in this browser.");
  }
  const [handle] = await w.showOpenFilePicker({
    multiple: false,
    types: LIBRARY_FILE_TYPES,
  });
  if (!handle) throw new Error("No file selected.");
  return handle;
}

export async function pickNewLibraryFile(
  suggestedName = "woundup-albums.yaml",
): Promise<ExtendedFileSystemFileHandle> {
  const w = window as WindowWithPickers;
  if (!w.showSaveFilePicker) {
    throw new Error("File System Access API is not supported in this browser.");
  }
  return w.showSaveFilePicker({
    suggestedName,
    types: LIBRARY_FILE_TYPES,
  });
}

export async function queryFilePermission(
  handle: ExtendedFileSystemFileHandle,
  mode: "read" | "readwrite",
): Promise<PermissionState> {
  if (typeof handle.queryPermission !== "function") return "granted";
  return handle.queryPermission({ mode });
}

export async function ensureFilePermission(
  handle: ExtendedFileSystemFileHandle,
  mode: "read" | "readwrite",
): Promise<boolean> {
  if (typeof handle.queryPermission === "function") {
    const current = await handle.queryPermission({ mode });
    if (current === "granted") return true;
  }
  if (typeof handle.requestPermission === "function") {
    const next = await handle.requestPermission({ mode });
    return next === "granted";
  }
  return true;
}

export async function readLibraryFile(handle: ExtendedFileSystemFileHandle): Promise<{
  text: string;
  lastModified: number;
  format: LibraryFormat;
  name: string;
}> {
  const file = await handle.getFile();
  const text = await file.text();
  return {
    text,
    lastModified: file.lastModified,
    format: inferFormatFromFileName(file.name),
    name: file.name,
  };
}

export async function writeLibraryFile(
  handle: ExtendedFileSystemFileHandle,
  content: string,
): Promise<{ lastModified: number }> {
  const granted = await ensureFilePermission(handle, "readwrite");
  if (!granted) {
    throw new Error("Write permission denied for linked file.");
  }
  const writable = await handle.createWritable();
  try {
    await writable.write(content);
  } finally {
    await writable.close();
  }
  const updated = await handle.getFile();
  return { lastModified: updated.lastModified };
}

export async function checkDiskFileModified(
  handle: ExtendedFileSystemFileHandle,
  lastKnownModifiedMs?: number,
): Promise<{ modified: boolean; currentModifiedMs: number }> {
  const file = await handle.getFile();
  const currentModifiedMs = file.lastModified;
  if (lastKnownModifiedMs === undefined) {
    return { modified: false, currentModifiedMs };
  }
  return {
    modified: currentModifiedMs > lastKnownModifiedMs,
    currentModifiedMs,
  };
}

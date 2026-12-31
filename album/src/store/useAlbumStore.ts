import { create } from "zustand";
import { createLibrarySlice } from "./librarySlice";
import { createPlaybackSlice } from "./playbackSlice";
import { createSyncSlice } from "./syncSlice";
import {
  resolveRestoredNavigation,
  type ActiveSessionBlock,
  type ActiveView,
  type AlbumStoreState,
  type TagFilterState,
} from "./types";
import { createUiSlice } from "./uiSlice";

export { resolveRestoredNavigation };
export type { ActiveSessionBlock, ActiveView, AlbumStoreState, TagFilterState };

export const useAlbumStore = create<AlbumStoreState>((...args) => ({
  ...createUiSlice(...args),
  ...createLibrarySlice(...args),
  ...createPlaybackSlice(...args),
  ...createSyncSlice(...args),
}));

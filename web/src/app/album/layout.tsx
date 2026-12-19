import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Wound Up — Album Rotation",
  description:
    "Local-first YouTube album playlists and rotation player PWA.",
  manifest: "/album/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Wound Up Album",
  },
  icons: {
    icon: [
      { url: "/album/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/album/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/album/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#020617",
  colorScheme: "dark",
};

export default function AlbumLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="pt-16 min-h-dvh flex flex-col">{children}</div>
  );
}

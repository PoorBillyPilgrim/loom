import {
  ChatCircleIcon,
  CompassIcon,
  HeadphonesIcon,
  type Icon,
  PlugsConnectedIcon,
  SignOutIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";
import type { LinkProps } from "@tanstack/react-router";

export type SidebarEntry =
  | {
      kind: "page";
      label: string;
      to: NonNullable<LinkProps["to"]>;
      icon: Icon;
    }
  | { kind: "logout"; label: string; icon: Icon };

export type SidebarGroups = { top: SidebarEntry[]; bottom: SidebarEntry[] };

// Only the Owner uploads Streaming History
const UPLOAD: SidebarEntry = {
  kind: "page",
  label: "Upload",
  to: "/upload",
  icon: UploadSimpleIcon,
};

export function sidebarGroups(isOwner: boolean): SidebarGroups {
  return {
    top: [
      {
        kind: "page",
        label: "Listening",
        to: "/listening",
        icon: HeadphonesIcon,
      },
      {
        kind: "page",
        label: "Conversation",
        to: "/conversation",
        icon: ChatCircleIcon,
      },
      { kind: "page", label: "Explore", to: "/explore", icon: CompassIcon },
    ],
    bottom: [
      {
        kind: "page",
        label: "Connections",
        to: "/connections",
        icon: PlugsConnectedIcon,
      },
      ...(isOwner ? [UPLOAD] : []),
      { kind: "logout", label: "Log out", icon: SignOutIcon },
    ],
  };
}

import {
  ChatCircleIcon,
  CompassIcon,
  HeadphonesIcon,
  PlugsConnectedIcon,
  SignOutIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react";
import { describe, expect, it } from "vitest";
import { type SidebarEntry, sidebarGroups } from "@/ui/sidebar";

const withoutIcons = (entries: SidebarEntry[]) =>
  entries.map(({ icon: _icon, ...entry }) => entry);

const icons = (entries: SidebarEntry[]) => entries.map(entry => entry.icon);

describe("sidebarGroups", () => {
  it.each([
    ["the Owner", true],
    ["other Listeners", false],
  ])(
    "starts with Listening, Conversation and Explore for %s",
    (_who, isOwner) => {
      expect(withoutIcons(sidebarGroups(isOwner).top)).toEqual([
        { kind: "page", label: "Listening", to: "/listening" },
        { kind: "page", label: "Conversation", to: "/conversation" },
        { kind: "page", label: "Explore", to: "/explore" },
      ]);
    },
  );

  it("ends with Connections, Upload and Log out for the Owner", () => {
    expect(withoutIcons(sidebarGroups(true).bottom)).toEqual([
      { kind: "page", label: "Connections", to: "/connections" },
      { kind: "page", label: "Upload", to: "/upload" },
      { kind: "logout", label: "Log out" },
    ]);
  });

  it("leaves Upload out for other Listeners", () => {
    expect(withoutIcons(sidebarGroups(false).bottom)).toEqual([
      { kind: "page", label: "Connections", to: "/connections" },
      { kind: "logout", label: "Log out" },
    ]);
  });

  it("gives each entry its icon", () => {
    const { top, bottom } = sidebarGroups(true);

    expect(icons(top)).toEqual([HeadphonesIcon, ChatCircleIcon, CompassIcon]);
    expect(icons(bottom)).toEqual([
      PlugsConnectedIcon,
      UploadSimpleIcon,
      SignOutIcon,
    ]);
  });
});

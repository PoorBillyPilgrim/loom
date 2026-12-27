import { Anchor, NavLink, Stack } from "@mantine/core";
import { Link, useLocation } from "@tanstack/react-router";
import { type SidebarEntry, sidebarGroups } from "@/ui/sidebar";

export function SidebarNav({ isOwner }: { isOwner: boolean }) {
  const { top, bottom } = sidebarGroups(isOwner);

  return (
    <Stack h="100%" justify="space-between" gap="md">
      <Stack gap={4}>
        <LoomHome mb="sm" />
        {top.map(entry => (
          <SidebarLink key={entry.label} entry={entry} />
        ))}
      </Stack>
      <Stack gap={4}>
        {bottom.map(entry => (
          <SidebarLink key={entry.label} entry={entry} />
        ))}
      </Stack>
    </Stack>
  );
}

export function LoomHome({ mb }: { mb?: string }) {
  return (
    <Anchor
      component={Link}
      to="/"
      c="inherit"
      underline="never"
      fw={700}
      size="lg"
      mb={mb}
    >
      Loom
    </Anchor>
  );
}

function SidebarLink({ entry }: { entry: SidebarEntry }) {
  const pathname = useLocation({ select: location => location.pathname });
  const icon = <entry.icon size={20} />;

  if (entry.kind === "logout") {
    return (
      <form method="post" action="/auth/logout">
        <NavLink
          component="button"
          type="submit"
          label={entry.label}
          leftSection={icon}
        />
      </form>
    );
  }

  return (
    <NavLink
      component={Link}
      to={entry.to}
      label={entry.label}
      leftSection={icon}
      active={pathname === entry.to}
    />
  );
}

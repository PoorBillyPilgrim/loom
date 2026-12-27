import { AppShell, Burger, Drawer, Group } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  Outlet,
  createFileRoute,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { getLoginState } from "@/server/session";
import { LoomHome, SidebarNav } from "@/ui/SidebarNav";

const SIDEBAR_WIDTH = 240;

export const Route = createFileRoute("/_signedIn")({
  beforeLoad: async () => {
    const { loggedIn, isOwner } = await getLoginState();
    if (!loggedIn) throw redirect({ to: "/" });
    return { isOwner };
  },
  component: SignedInLayout,
});

function SignedInLayout() {
  const { isOwner } = Route.useRouteContext();
  const [menuOpened, menu] = useDisclosure();
  const router = useRouter();

  // Following any link closes the narrow-screen menu, even the current page's
  useEffect(
    () => router.subscribe("onBeforeNavigate", menu.close),
    [router, menu.close],
  );

  return (
    <AppShell
      // The top bar only shows on narrow screens, where the sidebar becomes a menu
      header={{ height: { base: 48, sm: 0 } }}
      navbar={{
        width: SIDEBAR_WIDTH,
        breakpoint: "sm",
        collapsed: { mobile: true, desktop: false },
      }}
    >
      <AppShell.Header hiddenFrom="sm" px="md">
        <Group h="100%" gap="sm">
          <Burger
            opened={menuOpened}
            onClick={menu.toggle}
            size="sm"
            aria-label="Open menu"
          />
          <LoomHome />
        </Group>
      </AppShell.Header>
      <AppShell.Navbar p="md">
        <SidebarNav isOwner={isOwner} />
      </AppShell.Navbar>
      <Drawer
        opened={menuOpened}
        onClose={menu.close}
        size={SIDEBAR_WIDTH}
        withCloseButton={false}
        hiddenFrom="sm"
        styles={{ body: { height: "100%" } }}
      >
        <nav style={{ height: "100%" }}>
          <SidebarNav isOwner={isOwner} />
        </nav>
      </Drawer>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}

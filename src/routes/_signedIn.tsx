import {
  AppShell,
  Burger,
  Drawer,
  Group,
  useMantineTheme,
} from "@mantine/core";
import { useDisclosure, useMediaQuery } from "@mantine/hooks";
import {
  Outlet,
  createFileRoute,
  redirect,
  useRouter,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { getLoginState } from "@/server/session";
import { HomeLink, SidebarNav } from "@/ui/SidebarNav";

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
  const [menuOpened, { toggle: toggleMenu, close: closeMenu }] =
    useDisclosure();
  const router = useRouter();

  // Following any link closes the narrow-screen menu, even the current page's
  useEffect(
    () => router.subscribe("onBeforeNavigate", closeMenu),
    [router, closeMenu],
  );

  // A menu left open while the window widens would keep blocking scroll and focus
  const theme = useMantineTheme();
  const wide = useMediaQuery(`(min-width: ${theme.breakpoints.sm})`);
  useEffect(() => {
    if (wide) closeMenu();
  }, [wide, closeMenu]);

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
            onClick={toggleMenu}
            size="sm"
            aria-label="Menu"
            aria-expanded={menuOpened}
          />
          <HomeLink />
        </Group>
      </AppShell.Header>
      {/* Off-screen links would still be reachable by keyboard and screen readers */}
      <AppShell.Navbar p="md" visibleFrom="sm">
        <SidebarNav isOwner={isOwner} />
      </AppShell.Navbar>
      <Drawer.Root
        opened={menuOpened}
        onClose={closeMenu}
        size={SIDEBAR_WIDTH}
        hiddenFrom="sm"
      >
        <Drawer.Overlay />
        {/* The menu has no visible title, so screen readers need its name */}
        <Drawer.Content aria-label="Menu">
          <Drawer.Body h="100%">
            <nav style={{ height: "100%" }}>
              <SidebarNav isOwner={isOwner} />
            </nav>
          </Drawer.Body>
        </Drawer.Content>
      </Drawer.Root>
      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}

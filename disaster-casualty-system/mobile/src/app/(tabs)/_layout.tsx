import { Ionicons } from "@expo/vector-icons";
import { GlassView } from "expo-glass-effect";
import { router, Tabs, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import type { BottomTabBarButtonProps } from "expo-router/build/react-navigation/bottom-tabs";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
  type ColorValue,
} from "react-native";

import {
  getAccessToken,
  getCurrentUser,
} from "../../auth/session";
import { useThemeMode } from "../../theme/theme-mode";

function TabIcon({
  color,
  focused,
  icon,
  activeIcon,
  activeIconColor,
  size = 26,
}: {
  color: ColorValue;
  focused: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
  activeIconColor: string;
  size?: number;
}) {
  return (
    <View style={styles.tabIconShell}>
      <Ionicons
        name={focused ? activeIcon : icon}
        size={size}
        color={focused ? activeIconColor : color}
      />
    </View>
  );
}

function TabBarButton({
  activeBackgroundColor,
  children,
  style,
  accessibilityState,
  ...props
}: BottomTabBarButtonProps & { activeBackgroundColor: string }) {
  return (
    <Pressable
      {...(props as React.ComponentProps<typeof Pressable>)}
      accessibilityState={accessibilityState}
      style={[
        style,
        styles.tabBarButton,
        accessibilityState?.selected && {
          backgroundColor: activeBackgroundColor,
        },
      ]}
    >
      {children}
    </Pressable>
  );
}

export default function TabLayout() {
  const [isSuperAdmin, setIsSuperAdmin] =
    useState(false);
  const [isCheckingSession, setIsCheckingSession] =
    useState(true);
  const [isAuthenticated, setIsAuthenticated] =
    useState(false);
  const { colors, isDark } = useThemeMode();
  const webGlassStyle =
    Platform.OS === "web"
      ? ({
          backdropFilter: "blur(18px)",
          WebkitBackdropFilter: "blur(18px)",
        } as Record<string, string>)
      : undefined;

  useFocusEffect(
    useCallback(() => {
      let isMounted = true;

      async function requireSession() {
        const [user, token] = await Promise.all([
          getCurrentUser(),
          getAccessToken(),
        ]);

        if (!isMounted) {
          return;
        }

        const hasSession = Boolean(user && token);

        setIsAuthenticated(hasSession);
        setIsSuperAdmin(user?.role === "super_admin");
        setIsCheckingSession(false);

        if (!hasSession) {
          router.replace("/login");
        }
      }

      void requireSession();

      return () => {
        isMounted = false;
      };
    }, []),
  );

  if (isCheckingSession || !isAuthenticated) {
    return null;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.text,
        tabBarInactiveBackgroundColor: "transparent",
        tabBarButton: (props) => (
          <TabBarButton
            {...props}
            activeBackgroundColor={colors.tabBarActiveBackground}
          />
        ),
        tabBarShowLabel: false,
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: "600",
          marginTop: 2,
        },
        tabBarStyle: {
          position: "absolute",
          left: 14,
          right: 14,
          bottom: Platform.OS === "android" ? 14 : 22,
          height: 50,
          paddingTop: 0,
          paddingBottom: 0,
          paddingVertical: 0,
          justifyContent: "center",
          borderTopWidth: 1,
          borderTopColor: isDark
            ? "rgba(164, 238, 242, 0.42)"
            : "rgba(0, 131, 143, 0.28)",
          borderColor: isDark
            ? "rgba(164, 238, 242, 0.42)"
            : "rgba(0, 131, 143, 0.28)",
          borderWidth: 1,
          borderRadius: 999,
          backgroundColor: "transparent",
          overflow: "hidden",
          elevation: 10,
          shadowColor: "#6B6B6B",
          shadowOpacity: 0.12,
          shadowRadius: 12,
          shadowOffset: {
            width: 0,
            height: 5,
          },
        },
        tabBarBackground: () => (
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <GlassView
              glassEffectStyle="regular"
              tintColor={isDark ? "#31585D" : "#E0F7FA"}
              colorScheme={isDark ? "dark" : "light"}
              style={[
                StyleSheet.absoluteFill,
                styles.glassTabBar,
                {
                  backgroundColor: isDark
                    ? "rgba(49, 88, 93, 0.42)"
                    : "rgba(224, 247, 250, 0.62)",
                },
                webGlassStyle,
              ]}
            />
            <View
              style={[
                styles.glassHighlight,
                {
                  backgroundColor: isDark
                    ? "rgba(255, 255, 255, 0.10)"
                    : "rgba(255, 255, 255, 0.42)",
                },
              ]}
            />
          </View>
        ),
        tabBarItemStyle: {
          flex: 1,
          minWidth: 0,
          height: 50,
          padding: 0,
          margin: 0,
          alignSelf: "stretch",
          alignItems: "center",
          justifyContent: "center",
        },
        tabBarIconStyle: {
          flex: 1,
          width: "100%",
          height: 50,
          margin: 0,
          alignItems: "center",
          justifyContent: "center",
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: "Home",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              color={color}
              focused={focused}
              icon="home-outline"
              activeIcon="home"
              activeIconColor={colors.tabBarActiveIcon}
            />
          ),
        }}
      />

      <Tabs.Screen
        name="records"
        options={{
          title: "Records",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              color={color}
              focused={focused}
              icon="folder-outline"
              activeIcon="folder"
              activeIconColor={colors.tabBarActiveIcon}
            />
          ),
        }}
      />

      <Tabs.Screen
        name="add-casualty"
        options={{
          href: isSuperAdmin ? null : undefined,
          title: "Add",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              color={color}
              focused={focused}
              icon="add-circle-outline"
              activeIcon="add-circle"
              activeIconColor={colors.tabBarActiveIcon}
              size={29}
            />
          ),
        }}
      />

      <Tabs.Screen
        name="drafts"
        options={{
          href: isSuperAdmin ? null : undefined,
          title: "Drafts",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              color={color}
              focused={focused}
              icon="document-text-outline"
              activeIcon="document-text"
              activeIconColor={colors.tabBarActiveIcon}
            />
          ),
        }}
      />

      <Tabs.Screen
        name="notifications"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, focused }) => (
            <TabIcon
              color={color}
              focused={focused}
              icon="person-outline"
              activeIcon="person"
              activeIconColor={colors.tabBarActiveIcon}
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabIconShell: {
    width: "100%",
    height: 50,
    alignSelf: "center",
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
  tabBarButton: {
    flex: 1,
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    overflow: "hidden",
  },
  glassTabBar: {
    borderRadius: 999,
  },
  glassHighlight: {
    position: "absolute",
    top: 1,
    left: 1,
    right: 1,
    height: 15,
    borderTopLeftRadius: 999,
    borderTopRightRadius: 999,
  },
});

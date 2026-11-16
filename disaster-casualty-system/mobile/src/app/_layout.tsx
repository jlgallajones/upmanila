import { Ionicons } from "@expo/vector-icons";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { API_BASE_URL } from "@/api/client";
import { CLIENT_DEPLOYMENT_VERSION } from "@/constants/deployment";
import { ThemeModeProvider, useThemeMode } from "@/theme/theme-mode";

const VERSION_CHECK_INTERVAL_MS = 60 * 1000;

function ApplicationUpdateNotice() {
  const { colors } = useThemeMode();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function checkDeploymentVersion() {
      try {
        const response = await fetch(`${API_BASE_URL}/version`, {
          headers: {
            Accept: "application/json",
            "X-DCMS-Client": "mobile",
          },
          cache: "no-store",
        });

        if (!response.ok) return;

        const payload = (await response.json()) as {
          data?: { version?: string };
        };
        const serverVersion = String(payload.data?.version ?? "").trim();

        if (
          isMounted &&
          serverVersion.length > 0 &&
          serverVersion !== CLIENT_DEPLOYMENT_VERSION
        ) {
          setUpdateAvailable(true);
        }
      } catch {
        // A version check must never block the application when the API is offline.
      }
    }

    void checkDeploymentVersion();
    const interval = setInterval(() => {
      void checkDeploymentVersion();
    }, VERSION_CHECK_INTERVAL_MS);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  if (!updateAvailable || dismissed) return null;

  return (
    <View
      pointerEvents="box-none"
      style={styles.updateNoticeLayer}
    >
      <View
        style={[
          styles.updateNotice,
          {
            backgroundColor: colors.surface,
            borderColor: colors.primary,
          },
        ]}
      >
        <View style={styles.updateNoticeCopy}>
          <Text style={[styles.updateNoticeTitle, { color: colors.text }]}>
            Please update your application
          </Text>
          <Text style={[styles.updateNoticeMessage, { color: colors.textSecondary }]}>
            A newer SCRIBER version is available.
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Dismiss application update notice"
          onPress={() => setDismissed(true)}
          style={({ pressed }) => [
            styles.updateNoticeButton,
            { backgroundColor: colors.primary },
            pressed && styles.updateNoticeButtonPressed,
          ]}
        >
          <Text style={styles.updateNoticeButtonText}>Dismiss</Text>
        </Pressable>
      </View>
    </View>
  );
}

function AppStack() {
  const { isDark } = useThemeMode();

  return (
    <>
      <StatusBar style={isDark ? "light" : "dark"} />

      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="privacy-policy" />
        <Stack.Screen name="terms-and-conditions" />
        <Stack.Screen name="about-us" />

        <Stack.Screen
          name="(tabs)"
          options={{ animation: "fade" }}
        />

        <Stack.Screen
          name="casualty/[id]"
          options={{
            animation: "slide_from_right",
          }}
        />
      </Stack>
      <ApplicationUpdateNotice />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
  });

  if (fontError) {
    throw fontError;
  }

  if (!fontsLoaded) {
    return null;
  }

  return (
    <ThemeModeProvider>
      <AppStack />
    </ThemeModeProvider>
  );
}

const styles = StyleSheet.create({
  updateNoticeLayer: {
    position: "absolute",
    top: 14,
    left: 12,
    right: 12,
    zIndex: 10000,
    alignItems: "center",
  },
  updateNotice: {
    width: "100%",
    maxWidth: 560,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: "#000000",
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  updateNoticeCopy: {
    flex: 1,
    minWidth: 0,
  },
  updateNoticeTitle: {
    fontSize: 14,
    fontWeight: "800",
  },
  updateNoticeMessage: {
    marginTop: 2,
    fontSize: 12,
  },
  updateNoticeButton: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  updateNoticeButtonPressed: {
    opacity: 0.78,
  },
  updateNoticeButtonText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
});

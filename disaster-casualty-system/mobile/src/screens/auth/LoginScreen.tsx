import { Ionicons } from "@expo/vector-icons";
import { createThemePalette } from "@/constants/theme";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { login, requestPasswordReset } from "../../api/auth";
import { saveSession } from "../../auth/session";
import ThemeToggleButton from "../../components/theme-toggle-button";
import { useThemeMode } from "../../theme/theme-mode";
import {
  getUserFriendlyMessage,
  logUiError,
} from "../../utils/uiMessages";

const COLORS = createThemePalette({
  maroon: "#242424",
  darkMaroon: "#6B6B6B",
  lightMaroon: "#3A3A3A",
  white: "#FFFFFF",
  background: "#FAFAFA",
  fieldBackground: "#FFFFFF",
  fieldBorder: "#E6E6E6",
  primaryText: "#6B6B6B",
  secondaryText: "#6B6B6B",
  mutedText: "#6B6B6B",
  warningBackground: "#FFF4F4",
  warningBorder: "#FFB7B7",
  warningText: "#D32626",
});

export default function LoginScreen() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [focusedField, setFocusedField] = useState<"email" | "password" | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRequestingPasswordReset, setIsRequestingPasswordReset] =
    useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [passwordResetMessage, setPasswordResetMessage] = useState<
    string | null
  >(null);
  const lightLoginHeaderBackground = "#f2f2f2";
  const [passwordResetMessageType, setPasswordResetMessageType] =
    useState<"success" | "error">("success");
  const { colors, isDark } = useThemeMode();

  function getLoginErrorMessage(error: unknown): string {
    const message =
      error instanceof Error ? error.message.trim() : "";
    const normalizedMessage = message.toLowerCase();

    if (normalizedMessage.includes("user does not exist")) {
      return "User does not exist.";
    }

    if (normalizedMessage.includes("wrong password")) {
      return "Wrong password. Please check your password and try again.";
    }

    if (
      normalizedMessage.includes("invalid email or password") ||
      normalizedMessage.includes("invalid login credentials")
    ) {
      return "Invalid email or password. Please check your credentials and try again.";
    }

    if (normalizedMessage.includes("email is not confirmed")) {
      return "This account is not ready for login yet. Please contact an administrator.";
    }

    if (normalizedMessage.includes("inactive")) {
      return "This account is inactive. Please contact an administrator.";
    }

    return getUserFriendlyMessage(
      error,
      "Unable to sign in. Please check your credentials and try again.",
    );
  }

  function handleEmailChange(value: string) {
    setEmail(value);
    setLoginError(null);
    setPasswordResetMessage(null);
  }

  function handlePasswordChange(value: string) {
    setPassword(value);
    setLoginError(null);
  }

  async function handleLogin() {
    if (!email.trim() || !password) {
      setLoginError("Please enter your email address and password.");
      Alert.alert(
        "Incomplete credentials",
        "Please enter your email address and password.",
      );
      return;
    }

    try {
      setIsSubmitting(true);
      setLoginError(null);

      const session = await login(email.trim(), password);
      await saveSession(session);

      router.replace("/home");
    } catch (error) {
      logUiError("Login failed", error);
      const message = getLoginErrorMessage(error);
      setLoginError(message);
      Alert.alert(
        "Login failed",
        message,
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function getPasswordResetRedirectUrl() {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      return `${window.location.origin}/reset-password`;
    }

    return Linking.createURL("/reset-password");
  }

  function handleForgotPassword() {
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      setPasswordResetMessageType("error");
      setPasswordResetMessage(
        "Enter your email address first so we can send the reset link.",
      );
      return;
    }

    void sendPasswordReset(trimmedEmail);
  }

  async function sendPasswordReset(targetEmail: string) {
    try {
      setIsRequestingPasswordReset(true);
      setPasswordResetMessageType("success");
      setPasswordResetMessage("Sending password reset link...");
      const message = await requestPasswordReset(
        targetEmail,
        getPasswordResetRedirectUrl(),
      );

      setPasswordResetMessageType("success");
      setPasswordResetMessage(
        message ||
          "If the account exists, a password reset email has been sent.",
      );

      Alert.alert(
        "Check your email",
        message ||
          "If the account exists, a password reset email has been sent.",
      );
    } catch (error) {
      logUiError("Password reset request failed", error);
      setPasswordResetMessageType("error");
      setPasswordResetMessage(
        getUserFriendlyMessage(
          error,
          "Please check your connection and try again.",
        ),
      );
      Alert.alert(
        "Unable to send reset link",
        getUserFriendlyMessage(
          error,
          "Please check your connection and try again.",
        ),
      );
    } finally {
      setIsRequestingPasswordReset(false);
    }
  }

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
        },
      ]}
    >
      <StatusBar
        barStyle={isDark ? "light-content" : "dark-content"}
        backgroundColor={isDark ? colors.background : lightLoginHeaderBackground}
      />

      <SafeAreaView
        edges={["top"]}
        style={[
          styles.headerSafeArea,
          {
            backgroundColor: isDark
              ? colors.background
              : lightLoginHeaderBackground,
          },
        ]}
      >
        <View
          style={[
            styles.header,
            {
              backgroundColor: isDark
                ? colors.background
                : lightLoginHeaderBackground,
            },
          ]}
        >
          <View style={styles.headerCircleLarge} />
          <View style={styles.headerCircleSmall} />

          <View style={styles.headerContent}>
            <View style={styles.iconBox}>
              <Image
                source={require("../../../assets/images/medsort.png")}
                style={styles.loginLogo}
                resizeMode="contain"
                accessibilityLabel="SCRIBER logo"
              />
            </View>

            <View style={styles.headerTextWrapper}>
              <Text
                style={[
                  styles.portalText,
                  { color: isDark ? "rgba(255, 255, 255, 0.78)" : "#3A3A3A" },
                ]}
              >
                SCRIBER RESPONDER PORTAL
              </Text>

              <Text
                style={[
                  styles.headerTitle,
                  { color: isDark ? COLORS.white : "#3A3A3A" },
                ]}
              >
                Responder Login{"\n"}
              </Text>
            </View>
          </View>
          <View style={styles.themeToggleSlot}>
            <ThemeToggleButton compact inverted />
          </View>
        </View>
      </SafeAreaView>

      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Text
            style={[
              styles.description,
              {
                color: colors.textSecondary,
              },
            ]}
          >
            Sign in with your official responder credentials to use SCRIBER,
            the Standardized Casualty Reporting for Incidents and Basic Emergency Response platform.
          </Text>

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text }]}>EMAIL ADDRESS</Text>

            <View
              style={[
                styles.inputContainer,
                focusedField === "email" && styles.inputContainerFocused,
                {
                  backgroundColor: colors.surface,
                  borderColor:
                    focusedField === "email" ? colors.primary : colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.inputIcon,
                  {
                    backgroundColor: colors.surface,
                    borderRightColor: colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="mail-outline"
                  size={19}
                  color={colors.primary}
                />
              </View>

              <TextInput
                value={email}
                onChangeText={handleEmailChange}
                style={[
                  styles.input,
                  styles.inputWebReset,
                  { color: colors.text, backgroundColor: colors.surface },
                ]}
                placeholder="responder@ndrrmc.gov.ph"
                placeholderTextColor={colors.textSecondary}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="emailAddress"
                returnKeyType="next"
                onFocus={() => setFocusedField("email")}
                onBlur={() => setFocusedField(null)}
              />
            </View>
          </View>

          <View style={styles.formGroup}>
            <Text style={[styles.label, { color: colors.text }]}>PASSWORD</Text>

            <View
              style={[
                styles.inputContainer,
                focusedField === "password" && styles.inputContainerFocused,
                {
                  backgroundColor: colors.surface,
                  borderColor:
                    focusedField === "password" ? colors.primary : colors.border,
                },
              ]}
            >
              <View
                style={[
                  styles.inputIcon,
                  {
                    backgroundColor: colors.surface,
                    borderRightColor: colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={19}
                  color={colors.primary}
                />
              </View>

              <TextInput
                value={password}
                onChangeText={handlePasswordChange}
                style={[
                  styles.input,
                  styles.inputWebReset,
                  { color: colors.text, backgroundColor: colors.surface },
                ]}
                placeholder="Enter your password"
                placeholderTextColor={colors.textSecondary}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="password"
                returnKeyType="done"
                onSubmitEditing={handleLogin}
                onFocus={() => setFocusedField("password")}
                onBlur={() => setFocusedField(null)}
              />

              <Pressable
                style={styles.passwordToggle}
                onPress={() => setShowPassword((current) => !current)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={
                  showPassword ? "Hide password" : "Show password"
                }
              >
                <Ionicons
                  name={
                    showPassword
                      ? "eye-outline"
                      : "eye-off-outline"
                  }
                  size={20}
                  color={colors.primary}
                />
              </Pressable>
            </View>

            {loginError ? (
              <View style={styles.loginErrorCard}>
                <Ionicons
                  name="alert-circle-outline"
                  size={18}
                  color={COLORS.warningText}
                />

                <Text style={styles.loginErrorText}>
                  {loginError}
                </Text>
              </View>
            ) : null}

            <View style={styles.optionsRow}>
              <Pressable
                style={styles.rememberButton}
                onPress={() => setRememberMe((current) => !current)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: rememberMe }}
              >
                <View
                  style={[
                    styles.checkbox,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                    rememberMe && styles.checkboxChecked,
                  ]}
                >
                  {rememberMe ? (
                    <Ionicons
                      name="checkmark"
                      size={15}
                      color={COLORS.white}
                    />
                  ) : null}
                </View>

                <Text style={[styles.rememberText, { color: colors.textSecondary }]}>
                  Remember me
                </Text>
              </Pressable>

              <Pressable
                disabled={isRequestingPasswordReset}
                onPress={handleForgotPassword}
              >
                <Text style={[styles.forgotText, { color: colors.primary }]}>
                  {isRequestingPasswordReset
                    ? "Sending reset link..."
                    : "Forgot Password?"}
                </Text>
              </Pressable>
            </View>

            {passwordResetMessage ? (
              <View
                style={[
                  styles.passwordResetCard,
                    {
                    backgroundColor: colors.primarySoft,
                    borderColor: colors.selectedBorder,
                    },
                  passwordResetMessageType === "error" &&
                    styles.passwordResetCardError,
                ]}
              >
                <Ionicons
                  name={
                    passwordResetMessageType === "error"
                      ? "alert-circle-outline"
                      : "mail-outline"
                  }
                  size={18}
                  color={
                    passwordResetMessageType === "error"
                      ? COLORS.warningText
                      : colors.primary
                  }
                />
                <Text
                  style={[
                    styles.passwordResetText,
                    {
                      color:
                        passwordResetMessageType === "error"
                          ? COLORS.warningText
                          : colors.primary,
                    },
                  ]}
                >
                  {passwordResetMessage}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            disabled={isSubmitting}
            onPress={handleLogin}
            style={({ pressed }) => [
              styles.loginButton,
              {
                backgroundColor: colors.primary,
                shadowColor: colors.primary,
              },
              pressed && styles.loginButtonPressed,
              isSubmitting && styles.loginButtonDisabled,
            ]}
          >
            <Text style={styles.loginButtonText}>
              {isSubmitting ? "Signing in..." : "Sign in to SCRIBER"}
            </Text>
          </Pressable>

          <View style={styles.legalLinkRow}>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/privacy-policy")}
              hitSlop={10}
            >
              <Text style={[styles.legalLinkText, { color: colors.primary }]}>Privacy Policy</Text>
            </Pressable>
            <Text style={[styles.legalSeparator, { color: colors.textSecondary }]}>|</Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/terms-and-conditions")}
              hitSlop={10}
            >
              <Text style={[styles.legalLinkText, { color: colors.primary }]}>
                Terms & Conditions
              </Text>
            </Pressable>
            <Text style={[styles.legalSeparator, { color: colors.textSecondary }]}>|</Text>
            <Pressable
              accessibilityRole="link"
              onPress={() => router.push("/about-us" as never)}
              hitSlop={10}
            >
              <Text style={[styles.legalLinkText, { color: colors.primary }]}>About Us</Text>
            </Pressable>
          </View>

          <View
            style={[
              styles.warningCard,
              {
                backgroundColor: colors.warningBackground,
                borderColor: colors.warningBorder,
              },
            ]}
          >
            <Ionicons
              name="shield-outline"
              size={20}
              color={COLORS.warningText}
            />

            <Text style={styles.warningText}>
              This system contains sensitive disaster and victim
              data. Unauthorized access is prohibited and logged.
            </Text>
          </View>

          <Pressable
            style={styles.supportButton}
            onPress={() =>
              Alert.alert(
                "Technical support",
                "Please contact your Barangay IT Officer.",
              )
            }
          >
            <Text style={[styles.supportText, { color: colors.textSecondary }]}>
              Having trouble? Contact your Barangay IT Officer
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  keyboardContainer: {
    flex: 1,
  },

  headerSafeArea: {
    backgroundColor: COLORS.maroon,
  },
  header: {
    minHeight: 104,
    overflow: "hidden",
    backgroundColor: COLORS.maroon,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 12,
    justifyContent: "center",
  },
  themeToggleSlot: {
    position: "absolute",
    top: 12,
    right: 16,
    zIndex: 2,
  },
  headerCircleLarge: {
    position: "absolute",
    width: 190,
    height: 190,
    borderRadius: 95,
    top: -120,
    right: -55,
    backgroundColor: "rgba(255, 255, 255, 0.045)",
  },
  headerCircleSmall: {
    position: "absolute",
    width: 100,
    height: 100,
    borderRadius: 50,
    right: 55,
    bottom: -65,
    backgroundColor: "rgba(255, 255, 255, 0.07)",
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    zIndex: 1,
  },
  iconBox: {
    width: 64,
    height: 64,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.28)",
    backgroundColor: "rgba(255, 255, 255, 0.10)",
  },
  loginLogo: {
    width: 58,
    height: 58,
    borderRadius: 13,
  },
  headerTextWrapper: {
    flex: 1,
  },
  portalText: {
    color: "rgba(255, 255, 255, 0.78)",
    fontSize: 10,
    fontWeight: "600",
    letterSpacing: 1.7,
    marginBottom: 8,
  },
  headerTitle: {
    color: COLORS.white,
    fontSize: 21,
    lineHeight: 27,
    fontWeight: "800",
  },

  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 12,
    paddingTop: 15,
    paddingBottom: 28,
  },
  description: {
    color: COLORS.secondaryText,
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 25,
  },

  formGroup: {
    marginBottom: 19,
  },
  label: {
    color: COLORS.primaryText,
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 9,
  },
  inputContainer: {
    minHeight: 53,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.fieldBorder,
    borderRadius: 13,
    overflow: "hidden",
    backgroundColor: COLORS.fieldBackground,
  },
  inputContainerFocused: {
    borderWidth: 2,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.2,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    elevation: 1,
  },
  inputIcon: {
    width: 40,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -14,
    marginRight: 10,
    borderRightWidth: 1,
  },
  input: {
    flex: 1,
    minHeight: 51,
    paddingHorizontal: 0,
    color: COLORS.primaryText,
    fontSize: 14,
  },
  inputWebReset: {
    // React Native Web otherwise adds a browser outline to only the inner input.
    outlineStyle: "none",
    outlineWidth: 0,
  } as any,
  passwordToggle: {
    width: 32,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 6,
  },
  loginErrorCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 11,
    backgroundColor: COLORS.warningBackground,
  },
  loginErrorText: {
    flex: 1,
    marginLeft: 8,
    color: COLORS.warningText,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },

  optionsRow: {
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
  },
  rememberButton: {
    flexDirection: "row",
    alignItems: "center",
  },
  checkbox: {
    width: 21,
    height: 21,
    borderWidth: 2,
    borderColor: "#C8D2E2",
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
    backgroundColor: COLORS.surface,
  },
  checkboxChecked: {
    borderColor: COLORS.text,
    backgroundColor: COLORS.maroon,
  },
  rememberText: {
    color: COLORS.secondaryText,
    fontSize: 13,
  },
  forgotText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "600",
  },
  passwordResetCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: "#F0D8D9",
    borderRadius: 11,
    backgroundColor: COLORS.warningBackground,
  },
  passwordResetCardError: {
    borderColor: COLORS.warningBorder,
    backgroundColor: COLORS.warningBackground,
  },
  passwordResetText: {
    flex: 1,
    marginLeft: 8,
    color: COLORS.text,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
  },
  passwordResetTextError: {
    color: COLORS.warningText,
  },

  loginButton: {
    minHeight: 55,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 5,
    marginBottom: 20,
    backgroundColor: COLORS.maroon,
    shadowColor: COLORS.text,
    shadowOffset: {
      width: 0,
      height: 6,
    },
    shadowOpacity: 0.26,
    shadowRadius: 10,
    elevation: 7,
  },
  loginButtonPressed: {
    opacity: 0.87,
    transform: [{ scale: 0.99 }],
  },
  loginButtonDisabled: {
    opacity: 0.65,
  },
  loginButtonText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: "800",
  },
  legalLinkRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    marginBottom: 18,
  },
  legalLinkText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: "800",
  },
  legalSeparator: {
    color: COLORS.mutedText,
    fontSize: 12,
    fontWeight: "800",
  },

  warningCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 13,
    backgroundColor: COLORS.warningBackground,
  },
  warningText: {
    flex: 1,
    color: COLORS.warningText,
    fontSize: 11,
    lineHeight: 17,
    marginLeft: 10,
  },

  supportButton: {
    alignItems: "center",
    marginTop: 21,
    paddingVertical: 8,
  },
  supportText: {
    color: "#8293B2",
    fontSize: 11,
    textAlign: "center",
  },
});

import React, { useRef } from 'react';
import { Animated, Text, TextInput, TextInputProps, View, StyleSheet } from 'react-native';
import { PressableScale } from './motion';
import { colors, radius, spacing } from '../theme';

type TextFieldProps = TextInputProps & { label: string; optional?: boolean };

// Text input whose border and background glide to navy/white while focused.
export function TextField({ label, optional, onFocus, onBlur, style, ...rest }: TextFieldProps) {
  const focus = useRef(new Animated.Value(0)).current;
  const animateTo = (value: number) =>
    Animated.timing(focus, { toValue: value, duration: 160, useNativeDriver: false }).start();

  const borderColor = focus.interpolate({ inputRange: [0, 1], outputRange: [colors.border, colors.primary] });
  const backgroundColor = focus.interpolate({ inputRange: [0, 1], outputRange: [colors.background, colors.surface] });

  return (
    <View>
      <Text style={styles.label}>
        {label}
        {optional ? <Text style={styles.optional}> (optional)</Text> : null}
      </Text>
      <Animated.View style={[styles.box, { borderColor, backgroundColor }]}>
        <TextInput
          {...rest}
          style={[styles.input, style]}
          placeholderTextColor={colors.textMuted}
          onFocus={(e) => {
            animateTo(1);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            animateTo(0);
            onBlur?.(e);
          }}
        />
      </Animated.View>
    </View>
  );
}

type SelectFieldProps = {
  label: string;
  value?: string;
  placeholder: string;
  disabled?: boolean;
  onPress: () => void;
};

// Tappable field that opens a picker sheet.
export function SelectField({ label, value, placeholder, disabled, onPress }: SelectFieldProps) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <PressableScale onPress={onPress} disabled={disabled} scaleTo={0.985} style={[styles.select, disabled && styles.disabled]}>
        <Text style={value ? styles.selectValue : styles.selectPlaceholder} numberOfLines={2}>
          {value ?? placeholder}
        </Text>
        <Text style={styles.chevron}>▾</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 7 },
  optional: { color: colors.textMuted, fontSize: 11, fontWeight: '400' },
  box: { borderWidth: 1, borderRadius: radius.button },
  input: { paddingHorizontal: 15, paddingVertical: 13, color: colors.text, fontSize: 15, minHeight: 50 },
  select: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.button,
    paddingHorizontal: 15,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  disabled: { opacity: 0.55 },
  selectValue: { color: colors.text, fontSize: 15, flex: 1, marginRight: spacing.sm },
  selectPlaceholder: { color: colors.textMuted, fontSize: 15, flex: 1, marginRight: spacing.sm },
  chevron: { color: colors.primary, fontSize: 13 },
});

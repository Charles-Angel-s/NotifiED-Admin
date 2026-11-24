import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { FadeInUp, PressableScale } from './motion';
import { colors, radius, spacing } from '../theme';
import Icon from './Icon';
import { groupOrgsByCategory, type Org } from '../utils/catalog';

type Props = {
  organizations: Org[];
  selectedIds: string[];
  onToggle: (organizationId: string) => void;
  suggestedSchoolId?: number | null; // organizations of this school get a star
};

// A chip that "pops" when it becomes selected.
function OrgChip({
  label,
  selected,
  suggested,
  onPress,
}: {
  label: string;
  selected: boolean;
  suggested: boolean;
  onPress: () => void;
}) {
  const pop = useRef(new Animated.Value(1)).current;
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (selected) {
      Animated.sequence([
        Animated.timing(pop, { toValue: 1.1, duration: 90, useNativeDriver: true }),
        Animated.spring(pop, { toValue: 1, friction: 4, useNativeDriver: true }),
      ]).start();
    }
  }, [selected, pop]);

  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <PressableScale onPress={onPress} scaleTo={0.94} style={[styles.orgChip, selected && styles.orgChipSelected]}>
        <View style={styles.orgChipContent}>
          {selected ? <Icon name="check" size={14} color={colors.onPrimary} /> : suggested ? <Icon name="star" size={14} color={colors.warning} filled /> : null}
          <Text style={[styles.orgText, selected && styles.orgTextSelected]}>{label}</Text>
        </View>
      </PressableScale>
    </Animated.View>
  );
}

// Category chips, then the organizations inside the chosen category.
export default function OrgFollowPicker({ organizations, selectedIds, onToggle, suggestedSchoolId = null }: Props) {
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const grouped = useMemo(() => groupOrgsByCategory(organizations), [organizations]);
  const categories = Object.keys(grouped);
  const hasSuggestions =
    suggestedSchoolId !== null && organizations.some((o) => o.school_id === suggestedSchoolId);

  if (organizations.length === 0) {
    return (
      <View style={styles.emptyBox}>
        <Icon name="organizations" size={34} color={colors.primary} />
        <Text style={styles.emptyTitle}>No organizations yet</Text>
        <Text style={styles.emptyText}>Organizations show up here once the admin approves them.</Text>
      </View>
    );
  }

  return (
    <View>
      <View style={styles.chipRow}>
        {categories.map((cat) => {
          const active = activeCategory === cat;
          return (
            <PressableScale
              key={cat}
              scaleTo={0.94}
              onPress={() => setActiveCategory(active ? null : cat)}
              style={[styles.categoryChip, active && styles.categoryChipActive]}
            >
              <Text style={[styles.categoryText, active && styles.categoryTextActive]}>{cat}</Text>
            </PressableScale>
          );
        })}
      </View>

      {activeCategory && (
        <FadeInUp key={activeCategory} distance={10} style={styles.orgSection}>
          <Text style={styles.orgSectionTitle}>{activeCategory} Organizations</Text>
          {hasSuggestions && <View style={styles.suggestedHint}><Icon name="star" size={13} color={colors.warning} filled /><Text style={styles.suggestedHintText}>Suggested for your school</Text></View>}
          <View style={styles.chipRow}>
            {grouped[activeCategory].map((org) => (
              <OrgChip
                key={org.id}
                label={org.name}
                selected={selectedIds.includes(org.id)}
                suggested={suggestedSchoolId !== null && org.school_id === suggestedSchoolId}
                onPress={() => onToggle(org.id)}
              />
            ))}
          </View>
        </FadeInUp>
      )}

      <Text style={styles.selectedCount}>
        {selectedIds.length} organization{selectedIds.length !== 1 ? 's' : ''} selected
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  emptyBox: { alignItems: 'center', paddingVertical: spacing.xl },
  emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 4 },
  emptyText: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  categoryChip: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.chip,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  categoryChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  categoryText: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  categoryTextActive: { color: colors.onPrimary },
  orgSection: { marginTop: spacing.sm, marginBottom: spacing.sm },
  orgSectionTitle: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: spacing.sm },
  suggestedHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: spacing.sm },
  suggestedHintText: { color: colors.textMuted, fontSize: 11 },
  orgChip: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.button - 2,
    paddingVertical: 9,
    paddingHorizontal: 13,
  },
  orgChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  orgText: { color: colors.text, fontSize: 13 },
  orgChipContent: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  orgTextSelected: { color: colors.onPrimary, fontWeight: '600' },
  selectedCount: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: spacing.xs, textAlign: 'center' },
});

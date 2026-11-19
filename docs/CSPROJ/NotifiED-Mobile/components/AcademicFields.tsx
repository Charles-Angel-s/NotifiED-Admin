import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import PickerModal from './PickerModal';
import { SelectField, TextField } from './FormFields';
import { FadeInUp } from './motion';
import { spacing } from '../theme';
import { yearLevelOptionsFor, type Option, type Program, type School } from '../utils/catalog';

export type AcademicValue = {
  schoolId: number | null;
  programId: number | null;
  yearLevel: string;
  section: string;
};

type Props = {
  schools: School[];
  programs: Program[];
  value: AcademicValue;
  onChange: (next: AcademicValue) => void;
  disabled?: boolean;
};

// School -> Program -> Year level -> Section. Shared by profile setup and the profile screen.
export default function AcademicFields({ schools, programs, value, onChange, disabled = false }: Props) {
  const [picker, setPicker] = useState<'school' | 'program' | 'yearLevel' | null>(null);

  const programsInSchool = value.schoolId ? programs.filter((p) => p.school_id === value.schoolId) : [];
  const yearOptions = yearLevelOptionsFor(programs, value.programId);

  const schoolLabel = schools.find((s) => s.id === value.schoolId)?.name;
  const programLabel = programs.find((p) => p.id === value.programId)?.name;
  const yearLabel = yearOptions.find((y) => y.value === value.yearLevel)?.label;

  const options: Option[] =
    picker === 'school'
      ? schools.map((s) => ({ label: s.name, value: String(s.id) }))
      : picker === 'program'
      ? programsInSchool.map((p) => ({ label: p.name, value: String(p.id) }))
      : yearOptions;

  const selected =
    picker === 'school'
      ? String(value.schoolId ?? '')
      : picker === 'program'
      ? String(value.programId ?? '')
      : value.yearLevel;

  const title =
    picker === 'school' ? 'Select your school' : picker === 'program' ? 'Select your program' : 'Select your year level';

  const handlePick = (picked: string) => {
    if (picker === 'school') {
      onChange({ ...value, schoolId: Number(picked), programId: null, yearLevel: '' });
    } else if (picker === 'program') {
      onChange({ ...value, programId: Number(picked), yearLevel: '' });
    } else {
      onChange({ ...value, yearLevel: picked });
    }
    setPicker(null);
  };

  return (
    <View>
      <View style={styles.group}>
        <SelectField
          label="School"
          value={schoolLabel}
          placeholder="Select your school"
          disabled={disabled}
          onPress={() => setPicker('school')}
        />
      </View>

      <View style={styles.group}>
        <SelectField
          label="Program"
          value={programLabel}
          placeholder={value.schoolId ? 'Select your program' : 'Select a school first'}
          disabled={disabled || !value.schoolId}
          onPress={() => setPicker('program')}
        />
      </View>

      {value.programId !== null && yearOptions.length > 0 && (
        <FadeInUp style={styles.group} distance={10}>
          <SelectField
            label="Year Level"
            value={yearLabel}
            placeholder="Select your year level"
            disabled={disabled}
            onPress={() => setPicker('yearLevel')}
          />
        </FadeInUp>
      )}

      <View style={styles.group}>
        <TextField
          label="Section"
          placeholder="e.g. IT242"
          value={value.section}
          onChangeText={(section) => onChange({ ...value, section })}
          editable={!disabled}
          autoCapitalize="characters"
        />
      </View>

      <PickerModal
        visible={picker !== null}
        title={title}
        options={options}
        selected={selected}
        onSelect={handlePick}
        onClose={() => setPicker(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: spacing.md },
});
import { supabase } from './supabase';

export type ProgramLevel = 'shs' | 'associate' | 'bachelor' | 'masters';
export type Option = { label: string; value: string };

export type School = { id: number; code: string; name: string };
export type Program = { id: number; school_id: number; code: string; name: string; level: ProgramLevel };
export type Org = { id: string; name: string; school_id: number | null; category: string };

// Year-level choices depend on the program level (masters has none).
export const YEAR_LEVELS_BY_PROGRAM_LEVEL: Record<ProgramLevel, Option[]> = {
  shs: [
    { label: 'Grade 11', value: '11' },
    { label: 'Grade 12', value: '12' },
  ],
  associate: [
    { label: '1st Year', value: '1' },
    { label: '2nd Year', value: '2' },
  ],
  bachelor: [
    { label: '1st Year', value: '1' },
    { label: '2nd Year', value: '2' },
    { label: '3rd Year', value: '3' },
    { label: '4th Year', value: '4' },
  ],
  masters: [],
};

export function yearLevelOptionsFor(programs: Program[], programId: number | null): Option[] {
  const program = programs.find((p) => p.id === programId);
  return program ? YEAR_LEVELS_BY_PROGRAM_LEVEL[program.level] : [];
}

// Schools and programs come from the database, so there is one source of truth.
export async function fetchSchoolsAndPrograms(): Promise<{ schools: School[]; programs: Program[] }> {
  const [s, p] = await Promise.all([
    supabase.from('schools').select('id,code,name').order('id'),
    supabase.from('programs').select('id,school_id,code,name,level').order('id'),
  ]);
  if (s.error) throw s.error;
  if (p.error) throw p.error;
  return { schools: (s.data ?? []) as School[], programs: (p.data ?? []) as Program[] };
}

// Only active organizations are visible to students (enforced by the database).
export async function fetchOrganizations(): Promise<Org[]> {
  const { data, error } = await supabase
    .from('organizations')
    .select('id,name,school_id,category:organization_categories(name)')
    .order('name');
  if (error) throw error;
  return (data ?? []).map((o: any) => ({
    id: o.id as string,
    name: o.name as string,
    school_id: (o.school_id ?? null) as number | null,
    category: (o.category?.name ?? 'Other') as string,
  }));
}

export function groupOrgsByCategory(orgs: Org[]): Record<string, Org[]> {
  const grouped: Record<string, Org[]> = {};
  for (const org of orgs) {
    (grouped[org.category] ??= []).push(org);
  }
  return grouped;
}
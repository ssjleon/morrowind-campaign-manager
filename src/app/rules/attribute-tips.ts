import { AttributeId, SkillsData } from '../models';

export interface AttributeTip {
  /** What the attribute affects (Basic Rules, Attributes). */
  text: string;
  /** The skills and saving throws that use it. */
  extra: string;
}

/**
 * The explanation of each attribute. The skills come from each skill's own attribute, so the
 * list always matches what the skill checks use.
 */
export function attributeTips(
  data: Pick<SkillsData, 'attributes' | 'skills'>,
): Record<AttributeId, AttributeTip> {
  return Object.fromEntries(
    data.attributes.map(({ id, name, description }) => {
      const skills = data.skills.filter((s) => s.attributes.includes(id)).map((s) => s.name);
      return [
        id,
        {
          text: description,
          extra: `Skills: ${skills.join(', ')}. Also your ${name} saving throws.`,
        },
      ];
    }),
  ) as Record<AttributeId, AttributeTip>;
}

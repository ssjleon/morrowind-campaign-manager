import skillsJson from '../../../public/data/skills.json';
import { SkillsData } from '../models';
import { attributeTips } from './attribute-tips';

const data = skillsJson as unknown as SkillsData;

describe('attribute explanations', () => {
  it('explains all eight attributes in 1 to 4 short sentences', () => {
    const tips = attributeTips(data);
    expect(Object.keys(tips)).toEqual(data.attributeOrder);
    for (const { text } of Object.values(tips)) {
      expect(text).toMatch(/^Affects .+\.$/);
      expect(text.length).toBeLessThan(220);
    }
  });

  it("uses the book's wording for Strength and lists its skills and saves", () => {
    expect(attributeTips(data).strength).toEqual({
      text: 'Affects physical damage dealt with heavy weapons, carrying capacity and starting Health. Also determines maximum Fatigue.',
      extra:
        'Skills: Long Blade, Blunt Weapon, Axe, Hand-to-hand, Acrobatics, Armorer. Also your Strength saving throws.',
    });
  });

  it('lists Hand-to-hand under both of its attributes', () => {
    expect(attributeTips(data).speed.extra).toContain('Hand-to-hand');
  });

  it('explains Health, Magicka and Fatigue', () => {
    expect(data.derivedAttributes.map((d) => d.id)).toEqual(['health', 'magicka', 'fatigue']);
    for (const d of data.derivedAttributes) expect(d.description).toMatch(/^Affects .+\.$/);
  });
});

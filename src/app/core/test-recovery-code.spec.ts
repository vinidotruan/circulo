import { describe, expect, it } from 'vitest';
import { environment } from '../../environments/environment';
import { environment as emulators } from '../../environments/environment.emulators';
import { environment as staging } from '../../environments/environment.staging';
import { testRecoveryCode } from './config';

const CODE = 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA';

describe('código de recuperação fixo (Círculo)', () => {
  it('nenhum ambiente do Círculo traz código fixo', () => {
    for (const env of [environment, emulators, staging]) {
      expect(env.testRecoveryCode).toBeUndefined();
      expect(testRecoveryCode(env)).toBeUndefined();
    }
  });

  it('só vale no projeto de teste demo-circulo', () => {
    expect(testRecoveryCode({ ...emulators, testRecoveryCode: CODE })).toBe(CODE);
    expect(testRecoveryCode({ ...emulators, testRecoveryCode: CODE, firebase: { ...emulators.firebase!, projectId: 'circulo-prod' } })).toBeUndefined();
  });

  it('sem Firebase também não vale', () => {
    expect(testRecoveryCode({ ...emulators, testRecoveryCode: CODE, firebase: null })).toBeUndefined();
  });
});

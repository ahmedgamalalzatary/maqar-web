import { describe, expect, it } from 'vitest';
import { policyProblem, readAppBuild, uncheckedPhoneBuild, versionStatus } from '../../src/app-version.js';

const policy = { minBuild: 10, latestBuild: 14 };

describe('the app version check', () => {
  it('below the lowest is blocked, below the latest is told to update, else fine', () => {
    expect(versionStatus(9, policy)).toBe('blocked');
    expect(versionStatus(10, policy)).toBe('update');
    expect(versionStatus(13, policy)).toBe('update');
    expect(versionStatus(14, policy)).toBe('ok');
    expect(versionStatus(20, policy)).toBe('ok');
  });

  it('reads the build header only when it is a whole number from 1', () => {
    expect(readAppBuild('12')).toBe(12);
    expect(readAppBuild(undefined)).toBeNull();
    expect(readAppBuild('')).toBeNull();
    expect(readAppBuild('1.2')).toBeNull();
    expect(readAppBuild('0')).toBeNull();
    expect(readAppBuild('abc')).toBeNull();
    expect(readAppBuild('99999999999')).toBeNull();
  });

  it('a policy in code has whole builds from 1 and the latest never below the lowest', () => {
    const ios = { minBuild: 1, latestBuild: 1 };
    expect(policyProblem({ android: policy, ios })).toBeNull();
    expect(policyProblem({ android: { minBuild: 10, latestBuild: 9 }, ios })).toMatch(/android/);
    expect(policyProblem({ android: policy, ios: { minBuild: 0, latestBuild: 1 } })).toMatch(/ios/);
    expect(policyProblem({ android: policy, ios: { minBuild: 1.5, latestBuild: 2 } })).toMatch(/ios/);
  });

  it('knows a phone build from before the check by its HTTP client', () => {
    // React Native's own clients: OkHttp on Android, Apple's CFNetwork on iOS.
    expect(uncheckedPhoneBuild('okhttp/4.12.0')).toBe('android');
    expect(uncheckedPhoneBuild('MQR/135 CFNetwork/1568.100.1 Darwin/24.0.0')).toBe('ios');
    // Browsers (the dashboard, the website), scripts and servers are not phone builds.
    expect(uncheckedPhoneBuild('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBeNull();
    expect(uncheckedPhoneBuild('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36')).toBeNull();
    expect(uncheckedPhoneBuild('curl/8.5.0')).toBeNull();
    expect(uncheckedPhoneBuild('node')).toBeNull();
    expect(uncheckedPhoneBuild(undefined)).toBeNull();
  });
});

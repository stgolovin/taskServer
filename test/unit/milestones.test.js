import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMilestones } from '../../public/lib/dashboard-view.js';

function closedDays(count) {
  return Array.from({ length: count }, (_, index) => ({ date: `2026-11-${index + 1}`, status: 'closed' }));
}

describe('milestones', () => {
  it('earns the reached thresholds and exposes the next goal', () => {
    const stats = { streakDays: 4, weeklyStreak: 2 };
    const milestones = buildMilestones(stats, { days: closedDays(10) });
    const earned = milestones.filter((milestone) => milestone.achieved).map((milestone) => milestone.id);

    assert.deepEqual(earned, ['streak-3', 'closed-10', 'weekly-2']);
    assert.equal(milestones.find((milestone) => milestone.id === 'streak-7').achieved, false);
  });

  it('earns nothing without progress and names the first goal', () => {
    const milestones = buildMilestones({ streakDays: 0, weeklyStreak: 0 }, { days: [] });

    assert.equal(
      milestones.every((milestone) => !milestone.achieved),
      true,
    );
    assert.equal(milestones[0].id, 'streak-3');
  });

  it('earns every milestone on strong progress', () => {
    const milestones = buildMilestones({ streakDays: 100, weeklyStreak: 10 }, { days: closedDays(84) });

    assert.equal(
      milestones.every((milestone) => milestone.achieved),
      true,
    );
  });

  it('tolerates missing stats or activity', () => {
    const milestones = buildMilestones(null, null);

    assert.equal(
      milestones.every((milestone) => !milestone.achieved),
      true,
    );
  });
});

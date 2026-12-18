"""Why tokens are built per inherited copy, and why the windows are 32 markers wide.

Run it with no arguments:  python3 research/match-simulation.py

Relatives inherit one copy of a shared stretch, not both. Hashing a genotype mixes
both copies together, so a cousin's token only matches if the copies they did not
inherit together happen to be identical too. This simulates that, plus the effect
of sequencing errors, against unrelated people as a control.

Markers are treated as independent here, which real DNA is not, so the collision
rates below are optimistic. They are for choosing a design, not for publishing
accuracy claims.
"""

import math
import random

WINDOW = 32          # markers per window, as in app/src/lib/genome.ts
TRIALS = 20000
RNG = random.Random(1)


def reseed(tag):
    """Each measurement draws from its own stream, so one number cannot shift another."""
    global RNG
    RNG = random.Random(repr(tag))


def allele_frequencies(n):
    """Minor-allele frequencies skewed low, as on a genotyping array panel."""
    return [0.05 + 0.45 * RNG.random() ** 1.5 for _ in range(n)]


def haplotype(freqs):
    return [1 if RNG.random() < p else 0 for p in freqs]


def with_errors(values, rate, levels):
    other = lambda x: RNG.choice([v for v in range(levels) if v != x])
    return [x if RNG.random() >= rate else other(x) for x in values]


def genotype(h1, h2):
    return [a + b for a, b in zip(h1, h2)]


def one_window(error_rate, freqs):
    """A cousin pair sharing one copy, and an unrelated person, over one window."""
    shared = haplotype(freqs)
    other_a, other_b = haplotype(freqs), haplotype(freqs)
    stranger = [haplotype(freqs), haplotype(freqs)]

    genotypes = [
        with_errors(genotype(shared, other_a), error_rate, 3),
        with_errors(genotype(shared, other_b), error_rate, 3),
        with_errors(genotype(*stranger), error_rate, 3),
    ]
    copies = [
        [with_errors(shared, error_rate, 2), with_errors(other_a, error_rate, 2)],
        [with_errors(shared, error_rate, 2), with_errors(other_b, error_rate, 2)],
        [with_errors(h, error_rate, 2) for h in stranger],
    ]
    return genotypes, copies


def shares_a_copy(x, y):
    return bool({tuple(h) for h in x} & {tuple(h) for h in y})


def measure(error_rate):
    reseed(("measure", error_rate))
    freqs = allele_frequencies(WINDOW)
    found = {"genotype": 0, "copies": 0}
    false = {"genotype": 0, "copies": 0}
    for _ in range(TRIALS):
        (ga, gb, gu), (ca, cb, cu) = one_window(error_rate, freqs)
        found["genotype"] += ga == gb
        false["genotype"] += ga == gu
        found["copies"] += shares_a_copy(ca, cb)
        false["copies"] += shares_a_copy(ca, cu)
    return {k: (found[k] / TRIALS, false[k] / TRIALS) for k in found}


def collision_rate(window):
    """Chance two unrelated copies of one window are identical, averaged over panels."""
    reseed(("collision", window))
    logs = []
    for _ in range(5000):
        freqs = allele_frequencies(window)
        logs.append(sum(math.log(p * p + (1 - p) * (1 - p)) for p in freqs))
    per_copy = sum(math.exp(x) for x in logs) / len(logs)
    return 1 - (1 - per_copy) ** 4   # two copies each, so four pairings


print(f"One shared window of {WINDOW} markers, {TRIALS:,} trials per row.")
print(f"{'call errors':>12} {'one token per genotype':>24} {'one token per copy':>20}")
for rate in (0.0, 0.002, 0.01):
    r = measure(rate)
    cells = []
    for key in ("genotype", "copies"):
        detected, wrong = r[key]
        cells.append(f"{detected:5.1%} found, {wrong:6.2%} wrong")
    print(f"{rate:>11.1%} {cells[0]:>24} {cells[1]:>20}")

def fuzzy_rates(window, subset_size, subsets_per_window, error_rate):
    """An approximate scheme: hash several random subsets, so near-identical copies collide.

    This stands in for any 'clean it up before hashing' idea, a small in-proof model
    included: to tolerate differences it must map nearby copies to the same token,
    which is what lets unrelated people collide.
    """
    reseed(("fuzzy", window, subset_size, subsets_per_window, error_rate))
    freqs = allele_frequencies(window)
    subsets = [sorted(RNG.sample(range(window), subset_size)) for _ in range(subsets_per_window)]
    keys = lambda copies: {
        (i, tuple(h[j] for j in s)) for h in copies for i, s in enumerate(subsets)
    }
    found = wrong = 0
    for _ in range(TRIALS):
        _, (ca, cb, cu) = one_window(error_rate, freqs)
        ka = keys(ca)
        found += bool(ka & keys(cb))
        wrong += bool(ka & keys(cu))
    return found / TRIALS, wrong / TRIALS


print("\nApproximate (fuzzy) matching, 16-marker windows, 4 subsets of 12:")
for rate in (0.002, 0.01):
    found, wrong = fuzzy_rates(16, 12, 4, rate)
    print(f"{rate:>11.1%} {found:5.1%} found, {wrong:6.2%} wrong")

print("\nWindow size, with one token per inherited copy:")
print(f"{'markers':>8} {'found at 0.2% errors':>22} {'unrelated pair collides':>26}")
for window in (16, 32, 48, 64):
    rate = collision_rate(window)
    print(f"{window:>8} {(1 - 0.002) ** (2 * window):>21.1%} {'1 in ' + format(round(1 / rate), ','):>26}")

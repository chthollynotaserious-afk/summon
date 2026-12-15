#include "engine.hpp"
#include <algorithm>
#include <vector>

// v3: race-aware expansion.
//  - capture neutrals only when we reach them strictly before the enemy
//  - mop up 0-troop neutrals with tiny fleets
//  - exact arrival combat math: garrison grows every settle incl. arrival;
//    tie wipes both and leaves the node with 0 troops (owner keeps it)
//  - threatened nodes: reinforce to a strict margin, else evacuate

std::vector<Order> decide(const State& s) {
    const int n = (int)s.nodes.size();
    if (n == 0) return {};
    const int t = s.turn, maxT = s.max_turns;

    // per-node incoming info
    struct In { int troops = 0; int eta = 1 << 30; }; // eta = turns_left of earliest wave
    std::vector<In> myIn(n), foeIn(n);
    // wave lists for defense: (turns_left, troops)
    std::vector<std::vector<std::pair<int,int>>> myWaves(n), foeWaves(n);
    for (const auto& f : s.fleets) {
        if (f.owner == 1) { myIn[f.to].troops += f.troops; myWaves[f.to].push_back({f.turns_left, f.troops}); }
        else { foeIn[f.to].troops += f.troops; foeWaves[f.to].push_back({f.turns_left, f.troops}); }
    }
    for (int i = 0; i < n; ++i) {
        if (!myWaves[i].empty()) { auto m = *std::min_element(myWaves[i].begin(), myWaves[i].end()); myIn[i].eta = m.first; }
        if (!foeWaves[i].empty()) { auto m = *std::min_element(foeWaves[i].begin(), foeWaves[i].end()); foeIn[i].eta = m.first; }
    }

    std::vector<int> mine, theirs;
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner == 1) mine.push_back(i);
        else if (s.nodes[i].owner == 2) theirs.push_back(i);
    }
    if (mine.empty()) return {};

    std::vector<int> avail(n, 0);
    for (int u : mine) avail[u] = s.nodes[u].troops;
    std::vector<char> committed(n, 0); // troops already promised this turn

    std::vector<Order> out;

    // ---- 1. defense ----
    for (int i : mine) {
        if (foeWaves[i].empty()) continue;
        int g = s.nodes[i].growth;
        int troops = avail[i] - committed[i];
        if (troops <= 0) continue;
        // simulate waves: each wave j arrives after k_j settles
        bool holds = true;
        int curDef = troops; // garrison stays
        for (auto& w : foeWaves[i]) {
            int k = w.first;
            int def = curDef + g * k;
            for (auto& mw : myWaves[i]) if (mw.first <= k) def += mw.second;
            // note: our waves that already arrived in earlier waves' timing reduce...
            if (def < w.second + 2) { holds = false; break; }
            // attacker loses (w.second - def) if strictly less; node keeps def-w.second
            curDef = std::max(0, def - w.second);
        }
        if (holds) continue;
        // try to reinforce to survive first wave with margin
        int k1 = foeIn[i].eta;
        int def1 = troops + g * k1;
        for (auto& mw : myWaves[i]) if (mw.first <= k1) def1 += mw.second;
        int deficit = foeIn[i].troops + 2 - def1; // cover all waves roughly
        int bestU = -1;
        for (int u : mine) {
            if (u == i) continue;
            int spare = avail[u] - committed[u];
            if (spare < deficit) continue;
            if (bestU < 0 || s.dist[u][i] < s.dist[bestU][i]) bestU = u;
        }
        if (bestU >= 0 && deficit > 0) {
            int send = std::min(avail[bestU] - committed[bestU], deficit + 1);
            committed[bestU] += send;
            out.push_back({bestU, i, send});
            continue;
        }
        // hopeless: evacuate garrison to a rear node (far from all enemy nodes)
        int bestTo = -1, bestScore = -1;
        for (int u : mine) {
            if (u == i) continue;
            int dFoe = 1 << 30;
            for (int e : theirs) dFoe = std::min(dFoe, s.dist[u][e]);
            if (dFoe > bestScore) { bestScore = dFoe; bestTo = u; }
        }
        if (bestTo >= 0 && troops >= 5) {
            committed[i] += troops;
            out.push_back({i, bestTo, troops});
        }
    }

    auto spareOf = [&](int u) { return avail[u] - committed[u]; };
    auto distFromMine = [&](int v, std::vector<int>& set, int& bestU) {
        int best = 1 << 30; bestU = -1;
        for (int u : set) {
            if (u == v) continue;
            if (s.dist[u][v] < best) { best = s.dist[u][v]; bestU = u; }
        }
    };

    // ---- 2. expansion candidates ----
    struct Cand { int from, to, troops; double score; };
    std::vector<Cand> cands;
    for (int v = 0; v < n; ++v) {
        const auto& nd = s.nodes[v];
        if (nd.owner == 1) continue;
        const int g = nd.growth;
        int uMe = -1;
        distFromMine(v, mine, uMe);
        if (uMe < 0) continue;
        int dMe = s.dist[uMe][v];
        int dFoe = 1 << 30;
        for (int e : theirs) dFoe = std::min(dFoe, s.dist[e][v]);

        // enemy fleets already heading to v (reinforce whoever owns it)
        int foeEnRoute = 0;
        for (const auto& f : s.fleets) if (f.owner == 2 && f.to == v) foeEnRoute += f.troops;

        if (nd.owner == 0) {
            // neutral
            int need = nd.troops + g * dMe + 1;
            if (nd.troops == 0) {
                // mop-up: tiny fleet, only if we get there no later than enemy
                if (dMe > dFoe) continue;
                need = 1;
                if (spareOf(uMe) < 1) continue;
                double score = 50.0 + 5.0 * g; // cheap, do it
                cands.push_back({uMe, v, std::min(need, spareOf(uMe)), score});
                continue;
            }
            if (dMe >= dFoe) continue; // enemy gets there first or tie-waste
            int R = maxT - (t + dMe);
            if (R < 3) continue;
            double score = 1.0 * g * R - 0.3 * need - 5;
            if (score <= 0) continue;
            cands.push_back({uMe, v, need, score});
        } else {
            // enemy node: verified mass attack
            int def = nd.troops + g * dMe + foeEnRoute;
            int R = maxT - (t + dMe);
            if (R < 8) continue;
            int need = def + 5 + g;
            double score = 1.6 * g * R - 1.5 * need - 10;
            if (score <= 0) continue;
            cands.push_back({uMe, v, need, score});
        }
    }
    std::sort(cands.begin(), cands.end(), [](const Cand& a, const Cand& b) {
        return a.score > b.score;
    });
    for (const auto& c : cands) {
        if (c.from == c.to) continue;
        int spare = spareOf(c.from);
        if (spare < c.troops) continue;
        // re-verify affordability vs current node troops
        committed[c.from] += c.troops;
        out.push_back({c.from, c.to, c.troops});
    }
    return out;
}
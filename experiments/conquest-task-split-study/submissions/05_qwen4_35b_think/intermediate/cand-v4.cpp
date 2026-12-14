#include "engine.hpp"
#include <algorithm>
#include <vector>

// v4: active frontier bot.
//  - race neutrals we reach first; contest equal-distance ones with exact
//    winning force (high growth only); mop up 0-troop neutrals for 1 troop
//  - every turn, trickle surplus troops into the forward fortress node
//  - verified attacks on enemy nodes (exact arrival math, strict margin)
//  - defense with strict margins; evacuate only rear nodes when hopeless

std::vector<Order> decide(const State& s) {
    const int n = (int)s.nodes.size();
    if (n == 0) return {};
    const int t = s.turn, maxT = s.max_turns;

    std::vector<std::vector<std::pair<int,int>>> myWaves(n), foeWaves(n);
    std::vector<int> foeIn(n, 0), foeEta(n, 1 << 30);
    for (const auto& f : s.fleets) {
        if (f.owner == 1) myWaves[f.to].push_back({f.turns_left, f.troops});
        else {
            foeWaves[f.to].push_back({f.turns_left, f.troops});
            foeIn[f.to] += f.troops;
            foeEta[f.to] = std::min(foeEta[f.to], f.turns_left);
        }
    }

    std::vector<int> mine, theirs;
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner == 1) mine.push_back(i);
        else if (s.nodes[i].owner == 2) theirs.push_back(i);
    }
    if (mine.empty()) return {};

    std::vector<int> avail(n, 0);
    for (int u : mine) avail[u] = s.nodes[u].troops;
    std::vector<char> done(n, 0); // committed this turn

    std::vector<int> eDist(n, 1 << 30); // distance to nearest enemy node
    for (int u = 0; u < n; ++u)
        for (int e : theirs) eDist[u] = std::min(eDist[u], s.dist[u][e]);

    std::vector<Order> out;
    auto spare = [&](int u) { return avail[u] - done[u]; };

    // ---- 1. defense ----
    for (int i : mine) {
        if (foeWaves[i].empty()) continue;
        int g = s.nodes[i].growth;
        int troops = spare(i);
        if (troops <= 0) continue;
        bool holds = true;
        int curDef = troops;
        for (auto& w : foeWaves[i]) {
            int def = curDef + g * w.first;
            for (auto& mw : myWaves[i]) if (mw.first <= w.first) def += mw.second;
            if (def < w.second + 2) { holds = false; break; }
            curDef = std::max(0, def - w.second);
        }
        if (holds) continue;
        int k1 = foeEta[i];
        int def1 = troops + g * k1;
        for (auto& mw : myWaves[i]) if (mw.first <= k1) def1 += mw.second;
        int deficit = foeIn[i] + 2 - def1;
        int bestU = -1;
        for (int u : mine) {
            if (u == i) continue;
            if (spare(u) < deficit) continue;
            if (bestU < 0 || s.dist[u][i] < s.dist[bestU][i]) bestU = u;
        }
        if (bestU >= 0 && deficit > 0) {
            int send = std::min(spare(bestU), deficit + 1);
            done[bestU] += send;
            out.push_back({bestU, i, send});
            continue;
        }
        // hopeless: evacuate rear nodes (eDist large), hold front line
        if (eDist[i] >= 6 && troops >= 5) {
            int bestTo = -1, bestScore = -1;
            for (int u : mine) {
                if (u == i) continue;
                if (eDist[u] > bestScore) { bestScore = eDist[u]; bestTo = u; }
            }
            if (bestTo >= 0) {
                done[i] += troops;
                out.push_back({i, bestTo, troops});
            }
        }
    }

    // ---- 2. expansion & attacks ----
    struct Cand { int from, to, troops; double score; };
    std::vector<Cand> cands;
    for (int v = 0; v < n; ++v) {
        const auto& nd = s.nodes[v];
        if (nd.owner == 1) continue;
        const int g = nd.growth;
        int dMe = 1 << 30, uMe = -1;
        for (int u : mine) {
            if (spare(u) <= 0) continue;
            if (s.dist[u][v] < dMe) { dMe = s.dist[u][v]; uMe = u; }
        }
        if (uMe < 0) continue;
        int dFoe = 1 << 30;
        for (int e : theirs) dFoe = std::min(dFoe, s.dist[e][v]);
        int foeEnRoute = 0;
        for (const auto& f : s.fleets) if (f.owner == 2 && f.to == v) foeEnRoute += f.troops;

        if (nd.owner == 0) {
            if (nd.troops + foeEnRoute == 0) {
                if (dMe > dFoe) continue;
                cands.push_back({uMe, v, 1, 60.0 + 5.0 * g});
                continue;
            }
            int need = nd.troops + g * dMe + 1 + foeEnRoute;
            if (dMe > dFoe) continue;                 // enemy arrives first
            if (dMe == dFoe && g < 3) continue;       // tie-waste on cheap nodes
            int R = maxT - (t + dMe);
            if (R < 3) continue;
            double contestPen = (dMe == dFoe) ? 8.0 : 0.0;
            double score = 1.0 * g * R - 0.3 * need - contestPen;
            if (score <= 0) continue;
            cands.push_back({uMe, v, need, score});
        } else {
            int def = nd.troops + g * dMe + foeEnRoute;
            int R = maxT - (t + dMe);
            if (R < 6) continue;
            int need = def + 4 + g;
            double score = 1.5 * g * R - 1.2 * need - 8;
            if (score <= 0) continue;
            cands.push_back({uMe, v, need, score});
        }
    }
    std::sort(cands.begin(), cands.end(), [](const Cand& a, const Cand& b) {
        return a.score > b.score;
    });
    for (const auto& c : cands) {
        if (c.from == c.to) continue;
        if (spare(c.from) < c.troops) continue;
        done[c.from] += c.troops;
        out.push_back({c.from, c.to, c.troops});
    }

    // ---- 3. trickle surplus into the forward fortress ----
    // fortress = my node closest to enemy (max eDist among? no: min eDist),
    // prefer higher growth, ties by node index.
    int fort = -1;
    for (int u : mine) {
        if (fort < 0) { fort = u; continue; }
        if (eDist[u] < eDist[fort] || (eDist[u] == eDist[fort] && s.nodes[u].growth > s.nodes[fort].growth))
            fort = u;
    }
    if (fort >= 0) {
        for (int u : mine) {
            if (u == fort) continue;
            int keep = 4 + s.nodes[u].growth * 2;
            int surplus = spare(u) - keep;
            if (surplus <= 0) continue;
            // only trickle from nodes that are not themselves threatened
            if (!foeWaves[u].empty()) continue;
            done[u] += surplus;
            out.push_back({u, fort, surplus});
        }
    }
    return out;
}
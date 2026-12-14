#include "engine.hpp"
#include <algorithm>
#include <vector>

// v2 candidate: minimal reactive defense, aggressive expansion.
// Reserve troops only at nodes with confirmed incoming enemy fleets;
// everything else flows into captures and attacks.

std::vector<Order> decide(const State& s) {
    const int n = (int)s.nodes.size();
    if (n == 0) return {};
    const int t = s.turn, maxT = s.max_turns;

    std::vector<int> foeIn(n, 0), foeEta(n, 1 << 30);
    for (const auto& f : s.fleets) {
        if (f.owner == 1) continue;
        int at = t + f.turns_left - 1;
        foeIn[f.to] += f.troops;
        foeEta[f.to] = std::min(foeEta[f.to], at);
    }

    std::vector<int> mine, theirs;
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner == 1) mine.push_back(i);
        else if (s.nodes[i].owner == 2) theirs.push_back(i);
    }
    if (mine.empty()) return {};

    std::vector<int> avail(n, 0);
    for (int u : mine) avail[u] = s.nodes[u].troops;

    auto spareOf = [&](int u) {
        int r = (foeIn[u] > 0) ? foeIn[u] + 2 : 0;
        return std::max(0, avail[u] - r);
    };

    std::vector<Order> out;

    // 1. defense: patch nodes whose local defense can't beat incoming.
    for (int i : mine) {
        if (!foeIn[i]) continue;
        int te = foeEta[i];
        int def = s.nodes[i].troops + s.nodes[i].growth * std::max(0, te - t);
        for (const auto& f : s.fleets)
            if (f.owner == 1 && f.to == i && t + f.turns_left - 1 <= te) def += f.troops;
        int deficit = foeIn[i] + 1 - def;
        if (deficit <= 0) continue;
        int bestU = -1;
        for (int u : mine) {
            if (u == i) continue;
            if (spareOf(u) < deficit) continue;
            if (bestU < 0 || s.dist[u][i] < s.dist[bestU][i]) bestU = u;
        }
        if (bestU >= 0) {
            int send = std::min(spareOf(bestU), deficit + 1);
            if (send <= 0) continue;
            avail[bestU] -= send;
            out.push_back({bestU, i, send});
        }
    }

    // 2. expansion & attacks, greedy by score.
    struct Cand { int from, to, troops; double score; };
    std::vector<Cand> cands;
    for (int v = 0; v < n; ++v) {
        if (s.nodes[v].owner == 1) continue;
        const int g = s.nodes[v].growth;
        int myD = 1 << 30, myU = -1;
        for (int u : mine) {
            if (spareOf(u) <= 0) continue;
            if (s.dist[u][v] < myD) { myD = s.dist[u][v]; myU = u; }
        }
        if (myU < 0) continue;
        int eta = t + myD - 1;
        int R = std::max(1, maxT - eta);
        if (s.nodes[v].owner == 0) {
            int need = s.nodes[v].troops + 1;
            double score = 1.0 * g * R - 0.35 * need;
            if (score <= 0) continue;
            int bestU = -1;
            for (int u : mine) {
                if (spareOf(u) < need) continue;
                if (bestU < 0 || s.dist[u][v] < s.dist[bestU][v]) bestU = u;
            }
            if (bestU < 0) continue;
            cands.push_back({bestU, v, need, score});
        } else {
            if (maxT - eta < 6) continue;
            int Dest = s.nodes[v].troops + g * std::max(0, eta - t) + foeIn[v];
            // enemy fleets heading TO an enemy node don't help us; ignore foeIn[v]
            // unless enemy is reinforcing from us (they aren't counted here).
            int margin = 8 + 2 * g;
            int need = Dest + margin;
            double score = 1.5 * g * (maxT - eta) - 1.2 * Dest - 10;
            if (score <= 0) continue;
            int bestU = -1;
            for (int u : mine) {
                if (spareOf(u) < need) continue;
                if (bestU < 0 || s.dist[u][v] < s.dist[bestU][v]) bestU = u;
            }
            if (bestU < 0) continue;
            cands.push_back({bestU, v, need, score});
        }
    }
    std::sort(cands.begin(), cands.end(), [](const Cand& a, const Cand& b) {
        return a.score > b.score;
    });
    for (const auto& c : cands) {
        if (spareOf(c.from) < c.troops) continue;
        avail[c.from] -= c.troops;
        out.push_back({c.from, c.to, c.troops});
    }
    return out;
}
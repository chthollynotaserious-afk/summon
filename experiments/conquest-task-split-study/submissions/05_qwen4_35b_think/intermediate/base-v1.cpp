#include "engine.hpp"
#include <algorithm>
#include <vector>

// v1: greedy economy bot. Capture high-growth neutrals early, defend against
// incoming enemy fleets, opportunistically attack weak high-growth enemy nodes.

namespace {

struct Act { int from, to, troops; double score; bool urgent; };

inline int mindist(const State& s, int u, const std::vector<int>& set) {
    int best = 1 << 30;
    for (int v : set) if (v >= 0) best = std::min(best, s.dist[u][v]);
    return best;
}

} // namespace

std::vector<Order> decide(const State& s) {
    const int n = (int)s.nodes.size();
    if (n == 0) return {};
    const int t = s.turn, maxT = s.max_turns;

    // fleets in state: turns_left k -> arrives at settlement of turn t+k-1
    std::vector<int> myIn(n, 0), foeIn(n, 0), foeInTurn(n, 1 << 30);
    std::vector<std::vector<std::pair<int,int>>> myArr(n); // (turn, troops)
    for (const auto& f : s.fleets) {
        int at = t + f.turns_left - 1;
        if (f.owner == 1) { myIn[f.to] += f.troops; myArr[f.to].push_back({at, f.troops}); }
        else { foeIn[f.to] += f.troops; foeInTurn[f.to] = std::min(foeInTurn[f.to], at); }
    }

    std::vector<int> mine, theirs;
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner == 1) mine.push_back(i);
        else if (s.nodes[i].owner == 2) theirs.push_back(i);
    }
    if (mine.empty()) return {};

    std::vector<int> avail(n, 0);
    for (int u : mine) avail[u] = s.nodes[u].troops;

    // distance from each of my nodes to nearest enemy node
    std::vector<int> foeDist(n, 1 << 30);
    for (int u = 0; u < n; ++u) foeDist[u] = mindist(s, u, theirs);

    // reserve: keep garrison at nodes that are threatened or forward
    std::vector<int> reserve(n, 0);
    for (int u : mine) {
        int r = 0;
        if (foeIn[u] > 0) r += foeIn[u] + 2;
        if (foeDist[u] <= 4) r += 12;
        reserve[u] = std::min(r, avail[u]);
    }

    std::vector<Act> acts;

    // ---- 1. defense: nodes with incoming enemy fleets ----
    for (int i : mine) {
        if (foeIn[i] == 0) continue;
        int te = foeInTurn[i];
        int def = s.nodes[i].troops + s.nodes[i].growth * (te - t);
        for (auto& a : myArr[i]) if (a.first <= te) def += a.second;
        int deficit = foeIn[i] + 1 - def;
        if (deficit <= 0) continue;
        // find cheapest source: closest node with spare troops
        int bestU = -1;
        for (int u : mine) {
            if (u == i) continue;
            int spare = avail[u] - reserve[u];
            if (spare < deficit) continue;
            if (bestU < 0 || s.dist[u][i] < s.dist[bestU][i]) bestU = u;
        }
        if (bestU >= 0) {
            int send = std::min(avail[bestU] - reserve[bestU], deficit + 2);
            acts.push_back({bestU, i, send, 1e9 - deficit, true});
        }
    }
    // execute defense first (approximate: mark troops committed)
    std::vector<char> done(acts.size(), 0);
    for (std::size_t k = 0; k < acts.size(); ++k) {
        Act& a = acts[k];
        if (!a.urgent) continue;
        int spare = avail[a.from] - reserve[a.from];
        int send = std::min(spare, a.troops);
        if (send > 0) { avail[a.from] -= send; a.troops = send; }
        else a.troops = 0;
        done[k] = 1;
    }

    // ---- 2. capture neutrals & attack enemy nodes ----
    struct Cand { Act a; };
    std::vector<Act> cands;
    for (int v = 0; v < n; ++v) {
        const auto& nd = s.nodes[v];
        if (nd.owner == 1) continue;
        bool neutral = (nd.owner == 0);
        int g = nd.growth;
        // my earliest arrival options
        int myD = 1 << 30, myU = -1;
        for (int u : mine) {
            if (avail[u] - reserve[u] <= 0) continue;
            if (s.dist[u][v] < myD) { myD = s.dist[u][v]; myU = u; }
        }
        if (myU < 0) continue;
        int myEta = t + myD - 1;
        // enemy earliest arrival & strength
        int enD = 1 << 30, enU = -1;
        for (int u : theirs) if (s.dist[u][v] < enD) { enD = s.dist[u][v]; enU = u; }
        int enEta = (enU >= 0) ? t + enD - 1 : 1 << 30;
        int enEff = 0;
        if (enU >= 0) {
            enEff = s.nodes[enU].troops + s.nodes[enU].growth * std::max(0, enEta - t);
            for (const auto& f : s.fleets)
                if (f.owner == 2 && f.to == v) enEff += f.troops;
        }

        if (neutral) {
            int need = nd.troops + 1;
            double penalty = 0;
            if (enU >= 0 && enEff >= nd.troops + 1) {
                if (enEta < myEta) { penalty = 60; need = std::max(need, nd.troops + enEff + 1); }
                else if (enEta == myEta) { penalty = 25; need = std::max(need, nd.troops + enEff + 1); }
            }
            int R = std::max(1, maxT - myEta);
            double score = g * R - 0.3 * need - penalty;
            if (score <= 0) continue;
            // pick source: closest with enough spare; else best spare
            int bestU = -1;
            for (int u : mine) {
                if (u == v) continue;
                int spare = avail[u] - reserve[u];
                if (spare < need) continue;
                if (bestU < 0 || s.dist[u][v] < s.dist[bestU][v]) bestU = u;
            }
            if (bestU < 0) continue;
            cands.push_back({bestU, v, need, score, false});
        } else {
            // attack enemy node
            int eta = myEta;
            int Rafter = std::max(0, maxT - eta);
            if (Rafter < 4) continue;
            int Dest = nd.troops + g * (eta - t) + foeIn[v];
            int margin = 10 + 3 * g;
            int need = Dest + margin;
            double score = 2.0 * g * Rafter - 2.0 * Dest - 15;
            if (score <= 0) continue;
            int bestU = -1;
            for (int u : mine) {
                if (u == v) continue;
                int spare = avail[u] - reserve[u];
                if (spare < need) continue;
                if (bestU < 0 || s.dist[u][v] < s.dist[bestU][v]) bestU = u;
            }
            if (bestU < 0) continue;
            cands.push_back({bestU, v, need, score, false});
        }
    }
    std::sort(cands.begin(), cands.end(), [](const Act& a, const Act& b) {
        return a.score > b.score;
    });
    for (const auto& c : cands) {
        int spare = avail[c.from] - reserve[c.from];
        if (spare < c.troops) continue;
        avail[c.from] -= c.troops;
        acts.push_back(c);
    }

    std::vector<Order> out;
    out.reserve(acts.size());
    for (const auto& a : acts) {
        if (a.troops <= 0) continue;
        if (a.from == a.to) continue;
        if (s.nodes[a.from].owner != 1) continue;
        out.push_back({a.from, a.to, a.troops});
    }
    return out;
}
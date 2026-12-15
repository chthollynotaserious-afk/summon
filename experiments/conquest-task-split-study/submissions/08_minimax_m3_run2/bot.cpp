// 攻城略地 - v1: 经济扩张型启发式
// 思路：以"占领节点的生长收入"为核心目标做贪心。
//  1) 防守：利用可见的对方在途部队，按到达回合补足防御兵力。
//  2) 扩张/进攻：对中立节点与敌方节点计算所需兵力与收益比，按分数贪心投入。
#include "engine.hpp"

#include <algorithm>
#include <utility>
#include <vector>

namespace {

constexpr double HOLD_FRAC = 0.20;   // 节点驻军比例（占总节点兵力）
constexpr int DEF_HORIZON = 4;       // 防守预判回合数

struct Plan {
    int n = 0;
    int turn = 0;
    int maxTurns = 200;
    std::vector<int> owner;
    std::vector<int> troops;
    std::vector<int> growth;
    std::vector<int> distTab;
    std::vector<std::vector<std::pair<int, int>>> eTo;  // (剩余路程, 兵力) 对方来袭
    std::vector<std::vector<std::pair<int, int>>> mTo;  // (剩余路程, 兵力) 我方增援

    int D(int i, int j) const { return distTab[(size_t)i * n + j]; }

    // 我方在第 v 节点、k 回合后（k=本回合，1=下一回合到达）结算时的总兵力
    int myForceAt(int v, int k) const {
        int g = troops[v] + growth[v] * k;
        for (const auto& pr : mTo[v])
            if (pr.first <= k) g += pr.second + growth[v] * (k - pr.first);
        return g;
    }
};

}  // namespace

std::vector<Order> decide(const State& s) {
    const int n = (int)s.nodes.size();
    if (n < 2) return {};

    Plan p;
    p.n = n;
    p.turn = s.turn;
    p.maxTurns = s.max_turns;
    p.owner.resize(n);
    p.troops.resize(n);
    p.growth.resize(n);
    p.distTab.assign((size_t)n * n, 0);
    const bool haveDist = (s.dist.size() == (size_t)n);
    for (int i = 0; i < n; ++i) {
        p.owner[i] = s.nodes[i].owner;
        p.troops[i] = s.nodes[i].troops;
        p.growth[i] = s.nodes[i].growth;
        for (int j = 0; j < n; ++j) {
            const int dd = haveDist ? s.dist[i][j]
                                    : distance(s.nodes[i].x, s.nodes[i].y, s.nodes[j].x, s.nodes[j].y);
            p.distTab[(size_t)i * n + j] = dd;
        }
    }
    p.eTo.assign(n, {});
    p.mTo.assign(n, {});
    for (const auto& f : s.fleets) {
        if (f.to < 0 || f.to >= n || f.turns_left <= 0) continue;
        if (f.owner == 1) p.mTo[f.to].push_back({f.turns_left, f.troops});
        else p.eTo[f.to].push_back({f.turns_left, f.troops});
    }

    std::vector<Order> out;

    // ---------- 资源与驻军 ----------
    long long nodeTroops = 0;
    int myNodes = 0;
    for (int i = 0; i < n; ++i) {
        if (p.owner[i] == 1) {
            nodeTroops += p.troops[i];
            ++myNodes;
        }
    }
    std::vector<int> spend(n, 0);  // 可自由支配的兵力
    std::vector<int> sent(n, 0);   // 本回合已派出
    int holdBase = 2;
    if (myNodes > 0) {
        holdBase = (int)((double)nodeTroops * HOLD_FRAC / myNodes);
        if (holdBase < 2) holdBase = 2;
    }
    for (int i = 0; i < n; ++i) {
        if (p.owner[i] != 1) continue;
        int h = holdBase;
        if (p.growth[i] >= 4) h = h * 3 / 2;  // 高生长节点多留兵
        if (h > p.troops[i]) h = p.troops[i];
        spend[i] = p.troops[i] - h;
    }

    // ---------- 防守：针对可见的来袭部队补防御 ----------
    for (int v = 0; v < n; ++v) {
        if (p.owner[v] != 1) continue;
        for (int k = 1; k <= DEF_HORIZON; ++k) {
            int ef = 0;
            for (const auto& pr : p.eTo[v])
                if (pr.first == k) ef += pr.second;
            if (ef <= 0) continue;
            const int mf = p.myForceAt(v, k);
            if (mf > ef) continue;  // 这一仗守得住
            const int need = ef - mf + 1;
            int best = -1, bestD = 1 << 28;
            for (int u = 0; u < n; ++u) {
                if (u == v || p.owner[u] != 1) continue;
                const int dd = p.D(u, v);
                if (dd > k) continue;  // 来不及
                const int can = p.troops[u] - sent[u];
                if (can <= 0) continue;
                if (dd < bestD) {
                    bestD = dd;
                    best = u;
                }
            }
            if (best < 0) continue;
            const int give = std::min(need, p.troops[best] - sent[best]);
            if (give <= 0) continue;
            out.push_back({best, v, give});
            sent[best] += give;
            break;  // 一处补防即可
        }
    }

    // ---------- 进攻/扩张 ----------
    // 目标 v 由 u 出发，路程 d；计算到达时需要的兵力。
    auto needFor = [&](int v, int d) -> int {
        int garr = p.troops[v];
        if (p.owner[v] == 2) garr += p.growth[v] * d;  // 敌方驻军随回合增长
        for (const auto& pr : p.eTo[v]) {
            if (pr.first <= d) {
                garr += pr.second + p.growth[v] * (pr.first < d ? d - pr.first : 0);
            }
        }
        int need = garr + 2 + 2 * p.growth[v];
        if (p.owner[v] == 2) need += garr / 4;  // 攻守兼备的节点多留余量
        return need;
    };

    struct Cand {
        double score;
        int u, v, need;
    };
    std::vector<Cand> cands;
    cands.reserve(n * n);
    for (int v = 0; v < n; ++v) {
        if (p.owner[v] == 1) continue;
        // 按距离由近及远找可负担的出发节点
        int chosenU = -1, chosenD = 0, chosenNeed = 0;
        double bestScore = 0;
        for (int u = 0; u < n; ++u) {
            if (p.owner[u] != 1) continue;
            const int d = p.D(u, v);
            if (d < 1) continue;
            const int need = needFor(v, d);
            if (need > spend[u] - sent[u]) continue;
            int rem = p.maxTurns - (p.turn + d - 1) + 1;
            if (rem < 1) rem = 1;
            double benefit = (double)p.growth[v] * rem;
            if (p.owner[v] == 2) benefit *= 1.30;  // 攻下敌点额外削弱对方
            double cost = (double)need + d;
            double score = benefit / (cost + 1.0);
            if (chosenU < 0 || score > bestScore) {
                bestScore = score;
                chosenU = u;
                chosenD = d;
                chosenNeed = need;
            }
        }
        if (chosenU < 0) continue;
        cands.push_back({bestScore, chosenU, v, chosenNeed});
    }
    std::sort(cands.begin(), cands.end(), [](const Cand& a, const Cand& b) {
        if (a.score != b.score) return a.score > b.score;
        return a.v < b.v;
    });
    for (const auto& c : cands) {
        const int can = spend[c.u] - sent[c.u];
        if (can < c.need) continue;
        out.push_back({c.u, c.v, c.need});
        sent[c.u] += c.need;
        if (out.size() >= 200) break;
    }

    return out;
}

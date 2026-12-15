#include "engine.hpp"
#include <algorithm>
#include <vector>

// 攻城略地 —— 单文件程序（候选 v4：守备纵深 + 弃守抢救 + 集中反攻）。
// 从对局日志得到的要点：
//   * 敌方会把兵力集中在后方的"银行"节点上（观察到 500+ 兵力的囤积），
//     再用多路同时抵达的波次逐个拔掉我方节点；只守薄弱的据点会被逐个吃掉；
//   * 刚拿下、只留 1 个兵的节点最容易被顺手吃掉，等于白送增长；
//   * 敌方在途部队可见，救不回来的节点要提前把守军撤回，别让兵白白被歼灭；
//   * 敌方前压节点守军很薄且被持续补给，可以用大波次集中反攻夺回来。
// 本版策略：
//   1) 防御优先：对已知来袭补足守军；补不回来就撤出守军保住兵力；
//   2) 守备纵深：每个据点维持一定守备（随增长提高），优先补最暴露的据点；
//   3) 扩张：以 T+1 的最小波次快速夺取中立节点，同一镜像对只取一个；
//   4) 反攻：兵力宽裕时用集中波次打掉敌方守军薄弱的前压节点。

namespace {

struct Wave {
    int arr;     // 落地后所在的局面回合
    int troops;
};

struct Target {
    int node;
    int level;
    double score;
};

constexpr int FBASE = 28;   // 据点保底守备
constexpr int FG = 3;       // 每点增长对应的额外守备
constexpr int FEED = 3;     // 估计敌方每回合对某节点的补给量
constexpr int EVAC = 12;    // 撤出守军的最小兵力门槛

inline int mirror(int j) { return (j % 2 == 0) ? j + 1 : j - 1; }

}  // namespace

std::vector<Order> decide(const State& s) {
    const int n = (int)s.nodes.size();
    std::vector<Order> out;
    if (n == 0) return out;

    const int turn = s.turn;
    const int horizon = s.max_turns > 0 ? s.max_turns : 200;

    std::vector<int> T(n), G(n), own(n);
    for (int i = 0; i < n; ++i) {
        T[i] = s.nodes[i].troops;
        G[i] = s.nodes[i].growth;
        own[i] = s.nodes[i].owner;
    }

    std::vector<std::vector<Wave>> ew(n), ow(n);
    for (const auto& f : s.fleets) {
        if (f.to < 0 || f.to >= n) continue;
        Wave w{turn + f.turns_left, f.troops};
        if (f.owner == 2) ew[f.to].push_back(w);
        else if (f.owner == 1) ow[f.to].push_back(w);
    }

    // 敌方据点离我方据点的最近距离（暴露度），以及我方节点到敌方节点的最近距离
    std::vector<int> exposure(n, 99), enemyNear(n, 99);
    for (int i = 0; i < n; ++i) {
        if (own[i] != 1) continue;
        for (int e = 0; e < n; ++e) {
            if (own[e] != 2) continue;
            exposure[i] = std::min(exposure[i], s.dist[i][e]);
        }
    }
    for (int e = 0; e < n; ++e) {
        if (own[e] != 2) continue;
        for (int i = 0; i < n; ++i)
            if (own[i] == 1) enemyNear[e] = std::min(enemyNear[e], s.dist[e][i]);
    }

    // 守备下限：前期几乎不留守备（多拿一个节点比多留几个兵更值钱，
    // 节点数决定增长总量）；中后期按增长建立守备纵深。
    std::vector<int> floorG(n, 0);
    for (int i = 0; i < n; ++i)
        if (own[i] == 1)
            floorG[i] = (turn <= 40) ? std::max(2, G[i]) : (FBASE + FG * G[i]);
    std::vector<int> used(n, 0);
    std::vector<int> avail(n, 0);
    for (int i = 0; i < n; ++i)
        if (own[i] == 1) avail[i] = std::max(0, T[i] - floorG[i]);

    auto our_in = [&](int j, int arr) {
        int v = 0;
        for (const Wave& o : ow[j]) if (o.arr <= arr) v += o.troops;
        return v;
    };
    auto their_in = [&](int j, int arr) {
        int v = 0;
        for (const Wave& e : ew[j]) if (e.arr <= arr) v += e.troops;
        return v;
    };

    // ---------- 第一阶段：防御已知来袭 ----------
    std::vector<char> hopeless(n, 0);
    std::vector<int> threatList;
    for (int j = 0; j < n; ++j)
        if (own[j] == 1 && !ew[j].empty()) threatList.push_back(j);
    // 先保增长高的据点：丢了增长高的点损失更大
    std::sort(threatList.begin(), threatList.end(), [&](int a, int b) { return G[a] > G[b]; });
    for (int j : threatList) {
        std::vector<Wave> w = ew[j];
        std::sort(w.begin(), w.end(), [](const Wave& a, const Wave& b) { return a.arr < b.arr; });
        int committed = 0;
        bool holdable = true;
        for (const Wave& wave : w) {
            int garrison = T[j] + (wave.arr - turn) * G[j] + our_in(j, wave.arr);
            int need = wave.troops - garrison - committed;
            if (need <= 0) continue;
            const int deadline = wave.arr - turn;
            std::vector<std::pair<int, int>> cands;
            for (int i = 0; i < n; ++i) {
                if (own[i] != 1 || i == j) continue;
                int d = s.dist[i][j];
                if (d > deadline) continue;
                cands.push_back({d, i});
            }
            std::sort(cands.begin(), cands.end());
            int got = 0;
            for (const auto& c : cands) {
                if (got >= need) break;
                int take = std::min(T[c.second] - used[c.second], need - got);
                if (take <= 0) continue;
                out.push_back({c.second, j, take});
                used[c.second] += take;
                avail[c.second] -= take;
                got += take;
            }
            committed += got;
            if (got < need) holdable = false;
        }
        if (!holdable) hopeless[j] = 1;
    }

    // ---------- 第二阶段：救不回来的据点，撤出守军 ----------
    // 只在守军可观、且增长低（丢了不心疼）时撤回兵力；
    // 增长高的据点宁可让守军一起损失，也要保住增长。
    for (int j = 0; j < n; ++j) {
        if (!hopeless[j] || T[j] < 10) continue;
        // 找一个安全的目标据点：没有来袭、离我方其他据点近
        int dest = -1, best = 1 << 28;
        for (int k = 0; k < n; ++k) {
            if (own[k] != 1 || k == j) continue;
            if (!ew[k].empty()) continue;
            int d = s.dist[j][k];
            if (d < best) { best = d; dest = k; }
        }
        if (dest < 0) continue;
        int move = T[j] - used[j] - 1;   // 至少留 1 个兵，保持归属
        if (move <= 0) continue;
        out.push_back({j, dest, move});
        used[j] += move;
        avail[j] -= move;
    }

    // ---------- 第三阶段：扩张（中立节点） ----------
    std::vector<Target> targets;
    for (int j = 0; j < n; ++j) {
        if (own[j] == 1) continue;
        int their_first = -1;
        for (const Wave& e : ew[j]) if (their_first < 0 || e.arr < their_first) their_first = e.arr;

        std::vector<int> levels;
        for (int i = 0; i < n; ++i)
            if (own[i] == 1 && i != j && avail[i] > 0) {
                int d = s.dist[i][j];
                if (std::find(levels.begin(), levels.end(), d) == levels.end()) levels.push_back(d);
            }
        std::sort(levels.begin(), levels.end());

        for (int d : levels) {
            const int arr = turn + d;
            const bool hi = false;
            int pool = 0;
            for (int i = 0; i < n; ++i)
                if (own[i] == 1 && i != j && s.dist[i][j] == d) pool += hi ? 0 : avail[i];
            if (pool <= 0) continue;

            int need = 0;
            double value = 0.0;
            if (own[j] == 0) {
                if (their_first >= 0 && their_first <= arr) break;
                need = T[j] + 1;
                // 与我方现有据点挨得近的节点更容易守（增援赶得到）
                int cluster = 99;
                for (int i = 0; i < n; ++i)
                    if (own[i] == 1) cluster = std::min(cluster, s.dist[i][j]);
                if (turn <= 18) {
                    // 前期预算紧张：先抢最便宜的节点，节点数量决定增长总量
                    value = 1e6 - 1000.0 * (T[j] + 1) + 10.0 * G[j] - 0.1 * d
                            + (cluster <= 5 ? 600.0 : 0.0);
                } else {
                    value = 1.0 * G[j] * (horizon - turn - d) / (double)(T[j] + 1) / 8.0
                            + (cluster <= 5 ? 3.0 : 0.0);
                }
            } else {
                if (turn <= 18) continue;   // 前期不分散兵力
                // 敌方据点：守军薄、离我方近、且我方兵力宽裕时才反攻
                int need_garrison = T[j] + (G[j] + FEED) * d + 1 + their_in(j, arr);
                if (T[j] > 30) continue;              // 守军厚的节点不值得打
                if (enemyNear[j] > 9) continue;       // 太远，来回太慢
                need = need_garrison + need_garrison / 4;   // 留冗余，应对敌方临时补给
                if (pool < need * 5 / 4) continue;
                value = 2.2 * G[j] + 10.0 - 0.6 * T[j];
            }
            if (pool < need) {
                if (own[j] == 0) break;
                continue;
            }
            double rem = std::max(0, horizon - arr) / (double)horizon;
            double score = value * (0.25 + 0.75 * rem) / (need + 25.0);
            targets.push_back({j, d, score});
            break;
        }
    }

    std::sort(targets.begin(), targets.end(), [](const Target& a, const Target& b) {
        return a.score != b.score ? a.score > b.score : a.node < b.node;
    });

    std::vector<char> pairTaken(n, 0);
    for (const Target& tg : targets) {
        const int j = tg.node;
        const int d = tg.level;
        const int arr = turn + d;
        const int m = mirror(j);
        if (m < n && own[m] == 0) {
            // 同一镜像对只取一个，避免双方同波抵达兵力相同而作废；
            // 但若敌方已有部队飞向镜像点，说明它已锁定那个点，本点可以照取。
            bool enemyLocked = !ew[m].empty();
            if (!enemyLocked && (pairTaken[m] || pairTaken[j])) continue;
            pairTaken[j] = 1;
        }
        int need = (own[j] == 0) ? (T[j] + 1) : (T[j] + (G[j] + FEED) * d + 1 + their_in(j, arr));
        if (own[j] != 0) need += need / 3;
        if (need < 1) need = 1;
        const bool hi = false;
        int pool = 0;
        for (int i = 0; i < n; ++i)
            if (own[i] == 1 && i != j && s.dist[i][j] == d) pool += hi ? 0 : avail[i];
        if (pool < need) continue;

        int left = need;
        for (int i = 0; i < n && left > 0; ++i) {
            if (own[i] != 1 || i == j) continue;
            if (s.dist[i][j] != d) continue;
            int take = std::min(hi ? 0 : avail[i], left);
            if (take <= 0) continue;
            out.push_back({i, j, take});
            used[i] += take;
            avail[i] -= take;
            left -= take;
        }
    }

    // ---------- 第四阶段：补足守备（优先最暴露的据点） ----------
    // 前压据点要保持一条"常驻补给流"：否则它既守不住，也挡不住对方的一波强攻。
    std::vector<int> weak;
    for (int i = 0; i < n; ++i)
        if (own[i] == 1 && T[i] < floorG[i]) weak.push_back(i);
    std::sort(weak.begin(), weak.end(), [&](int a, int b) {
        if (exposure[a] != exposure[b]) return exposure[a] < exposure[b];
        return G[a] > G[b];
    });
    for (int j : weak) {
        int need = floorG[j] - T[j];
        if (need <= 0) continue;
        std::vector<std::pair<int, int>> cands;
        for (int i = 0; i < n; ++i)
            if (own[i] == 1 && i != j && avail[i] > 0) cands.push_back({s.dist[i][j], i});
        std::sort(cands.begin(), cands.end());
        for (const auto& c : cands) {
            if (need <= 0) break;
            int take = std::min(avail[c.second], need);
            if (take <= 0) continue;
            out.push_back({c.second, j, take});
            used[c.second] += take;
            avail[c.second] -= take;
            need -= take;
        }
    }

    return out;
}

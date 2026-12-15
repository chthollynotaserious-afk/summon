#include "engine.hpp"
#include <algorithm>
#include <cmath>
#include <vector>

namespace {

struct NodeProj {
    int owner[22];
    int troops[22];
};

NodeProj project_node(const State& s, int u, int H) {
    NodeProj proj;
    int cur_owner = s.nodes[u].owner;
    int cur_troops = s.nodes[u].troops;
    int growth = s.nodes[u].growth;

    int arr[22][3] = {};
    for (const auto& f : s.fleets) {
        if (f.to == u && f.turns_left >= 1 && f.turns_left <= H) {
            arr[f.turns_left][f.owner] += f.troops;
        }
    }

    proj.owner[0] = cur_owner;
    proj.troops[0] = cur_troops;

    for (int t = 1; t <= H; ++t) {
        if (cur_owner != 0) {
            cur_troops += growth;
        }
        int p0 = (cur_owner == 0) ? cur_troops : 0;
        int p1 = (cur_owner == 1) ? cur_troops : 0;
        int p2 = (cur_owner == 2) ? cur_troops : 0;

        p1 += arr[t][1];
        p2 += arr[t][2];

        if (arr[t][1] > 0 || arr[t][2] > 0) {
            int vals[3] = {p0, p1, p2};
            int best_o = 0;
            if (vals[1] > vals[best_o]) best_o = 1;
            if (vals[2] > vals[best_o]) best_o = 2;

            int second_v = 0;
            int ties = 0;
            for (int o = 0; o < 3; ++o) {
                if (vals[o] == vals[best_o]) {
                    ties++;
                } else if (vals[o] > second_v) {
                    second_v = vals[o];
                }
            }
            if (ties > 1) {
                cur_troops = 0;
            } else {
                cur_owner = best_o;
                cur_troops = vals[best_o] - second_v;
            }
        }
        proj.owner[t] = cur_owner;
        proj.troops[t] = cur_troops;
    }
    return proj;
}

} // namespace

std::vector<Order> decide(const State& s) {
    int n = static_cast<int>(s.nodes.size());
    int rem_turns = s.max_turns - s.turn + 1;
    int H = std::min(20, rem_turns);

    std::vector<NodeProj> projs(n);
    for (int i = 0; i < n; ++i) {
        projs[i] = project_node(s, i, H);
    }

    // Distance to nearest enemy node
    std::vector<int> enemy_dist(n, 100);
    for (int i = 0; i < n; ++i) {
        for (int j = 0; j < n; ++j) {
            if (s.nodes[j].owner == 2) {
                enemy_dist[i] = std::min(enemy_dist[i], s.dist[i][j]);
            }
        }
    }

    // Compute safe surplus for each friendly node
    std::vector<int> avail(n, 0);
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner != 1) continue;
        int min_troops = s.nodes[i].troops;
        bool lost = false;
        for (int t = 1; t <= H; ++t) {
            if (projs[i].owner[t] != 1) {
                lost = true;
                break;
            }
            min_troops = std::min(min_troops, projs[i].troops[t]);
        }
        if (lost) {
            avail[i] = 0;
            continue;
        }
        // Keep a small reserve if enemy is close
        int reserve = 0;
        for (int j = 0; j < n; ++j) {
            if (s.nodes[j].owner == 2) {
                int d = s.dist[j][i];
                if (d <= 8) {
                    int threat = s.nodes[j].troops / 2 - d * s.nodes[i].growth;
                    if (threat > reserve) reserve = threat;
                }
            }
        }
        avail[i] = std::max(0, min_troops - std::max(0, reserve));
    }

    std::vector<Order> orders;

    // 1. Defend threatened friendly nodes
    for (int u = 0; u < n; ++u) {
        if (s.nodes[u].owner != 1) continue;
        int lost_t = -1;
        for (int t = 1; t <= H; ++t) {
            if (projs[u].owner[t] != 1) {
                lost_t = t;
                break;
            }
        }
        if (lost_t == -1) continue;

        int need = projs[u].troops[lost_t] + 1;
        std::vector<std::pair<int, int>> helpers;
        for (int v = 0; v < n; ++v) {
            if (v == u || avail[v] <= 0) continue;
            int d = s.dist[v][u];
            if (d <= lost_t) {
                helpers.push_back({d, v});
            }
        }
        std::sort(helpers.begin(), helpers.end());
        int total_can = 0;
        for (auto [d, v] : helpers) total_can += avail[v];
        if (total_can >= need) {
            for (auto [d, v] : helpers) {
                if (need <= 0) break;
                int send = std::min(avail[v], need);
                if (send > 0) {
                    orders.push_back({v, u, send});
                    avail[v] -= send;
                    need -= send;
                }
            }
        }
    }

    // 2. Evaluate targets (neutral and enemy)
    struct Target {
        int u;
        int target_t;
        int need;
        double score;
    };
    std::vector<Target> targets;

    for (int u = 0; u < n; ++u) {
        if (projs[u].owner[H] == 1) continue;

        // Find closest available friendly node
        int min_d = 100;
        for (int v = 0; v < n; ++v) {
            if (avail[v] > 0 && s.dist[v][u] < min_d) {
                min_d = s.dist[v][u];
            }
        }
        if (min_d > H || min_d >= rem_turns) continue;

        int t_arr = min_d;
        // If neutral and enemy is about to take it, consider sniping 1 turn after
        if (s.nodes[u].owner == 0) {
            for (int t = min_d; t <= std::min(H - 1, min_d + 4); ++t) {
                if (projs[u].owner[t] == 2) {
                    t_arr = t + 1;
                    break;
                }
            }
        }
        if (t_arr > H || t_arr >= rem_turns) continue;

        int cost = projs[u].troops[t_arr] + 1;
        int gain_turns = rem_turns - t_arr;
        int growth = s.nodes[u].growth;

        // Endgame check: don't take neutral nodes that lose troops overall
        if (projs[u].owner[t_arr] == 0 && gain_turns * growth <= cost) {
            continue;
        }

        double value = static_cast<double>(growth) * gain_turns;
        if (projs[u].owner[t_arr] == 2) {
            value *= 1.8; // Taking from enemy is double swing
        }
        // Prefer neutral targets closer to us than to enemy
        double dist_factor = 1.0 + 0.10 * t_arr;
        if (s.nodes[u].owner == 0 && enemy_dist[u] < t_arr) {
            dist_factor += 0.25 * (t_arr - enemy_dist[u]);
        }
        double sc = value / ((cost + 5.0) * dist_factor);
        targets.push_back({u, t_arr, cost, sc});
    }

    std::sort(targets.begin(), targets.end(), [](const Target& a, const Target& b) {
        return a.score > b.score;
    });

    for (const auto& tgt : targets) {
        int u = tgt.u;
        int t_arr = tgt.target_t;
        int need = tgt.need;

        std::vector<std::pair<int, int>> attackers;
        for (int v = 0; v < n; ++v) {
            if (v == u || avail[v] <= 0) continue;
            int d = s.dist[v][u];
            if (d <= t_arr && d >= t_arr - 2) {
                attackers.push_back({d, v});
            }
        }
        std::sort(attackers.begin(), attackers.end());
        int can_send = 0;
        for (auto [d, v] : attackers) can_send += avail[v];

        if (can_send >= need) {
            int rem_need = need;
            for (auto [d, v] : attackers) {
                if (rem_need <= 0) break;
                int send = std::min(avail[v], rem_need);
                if (send > 0) {
                    orders.push_back({v, u, send});
                    avail[v] -= send;
                    rem_need -= send;
                }
            }
        }
        if (orders.size() >= 900) break;
    }

    // 3. Rear-line logistics: forward remaining surplus toward front-line friendly nodes
    for (int v = 0; v < n; ++v) {
        if (avail[v] <= 2) continue;
        if (enemy_dist[v] <= 6) continue; // Already near front

        int best_front = -1;
        int best_score = 10000;
        for (int f = 0; f < n; ++f) {
            if (f == v || s.nodes[f].owner != 1) continue;
            if (enemy_dist[f] < enemy_dist[v]) {
                int sc = s.dist[v][f] + enemy_dist[f];
                if (sc < best_score) {
                    best_score = sc;
                    best_front = f;
                }
            }
        }
        if (best_front != -1) {
            orders.push_back({v, best_front, avail[v]});
            avail[v] = 0;
        }
        if (orders.size() >= 1000) break;
    }

    if (orders.size() > 1000) {
        orders.resize(1000);
    }
    return orders;
}

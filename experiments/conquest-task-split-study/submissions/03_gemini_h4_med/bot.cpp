#include "engine.hpp"
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <vector>

namespace {

struct SimResult {
    int owner;
    int troops;
};

inline void simulate_node_fast(const State& s, int node_idx, int horizon, int subtract_troops,
                               const std::vector<std::array<int, 3>>& incoming,
                               std::vector<SimResult>& out) {
    out.resize(horizon + 1);
    const auto& nd = s.nodes[node_idx];
    int cur_owner = nd.owner;
    int cur_troops = nd.troops - subtract_troops;
    if (cur_troops < 0) cur_troops = 0;
    out[0] = {cur_owner, cur_troops};

    for (int t = 1; t <= horizon; ++t) {
        if (cur_owner != 0) cur_troops += nd.growth;
        const auto& inc = incoming[t];
        if (inc[1] > 0 || inc[2] > 0) {
            int sums[3] = {0, 0, 0};
            bool part[3] = {false, false, false};
            sums[cur_owner] = cur_troops;
            part[cur_owner] = true;
            for (int k = 1; k <= 2; ++k) {
                if (inc[k] > 0) {
                    sums[k] += inc[k];
                    part[k] = true;
                }
            }
            int best_o = -1, second_o = -1;
            for (int k = 0; k < 3; ++k) {
                if (!part[k]) continue;
                if (best_o == -1 || sums[k] > sums[best_o]) {
                    second_o = best_o;
                    best_o = k;
                } else if (second_o == -1 || sums[k] > sums[second_o]) {
                    second_o = k;
                }
            }
            int top = sums[best_o];
            int sec = (second_o == -1) ? 0 : sums[second_o];
            if (second_o != -1 && top == sec) {
                cur_troops = 0;
            } else {
                cur_owner = best_o;
                cur_troops = top - sec;
            }
        }
        out[t] = {cur_owner, cur_troops};
    }
}

struct PolicyParams {
    double reserve_scale;
    double reinf_factor;
    double enemy_attack_bias;
};

struct PrecomputedInfo {
    int n;
    int rem_turns;
    int horizon;
    std::vector<std::vector<SimResult>> sims;
    std::vector<int> avail;
    std::vector<int> dist_to_enemy;
    std::vector<int> dist_to_us;
    std::vector<int> threat;
};

inline PrecomputedInfo precompute(const State& s) {
    PrecomputedInfo info;
    info.n = static_cast<int>(s.nodes.size());
    info.rem_turns = std::max(0, s.max_turns - s.turn + 1);
    info.horizon = std::min(21, info.rem_turns);
    const int n = info.n;
    const int H = info.horizon;

    std::vector<std::vector<std::array<int, 3>>> incoming(
        n, std::vector<std::array<int, 3>>(H + 1, {0, 0, 0}));
    for (const auto& f : s.fleets) {
        if (f.to >= 0 && f.to < n && f.turns_left >= 1 && f.turns_left <= H) {
            incoming[f.to][f.turns_left][f.owner] += f.troops;
        }
    }

    info.sims.resize(n);
    info.avail.assign(n, 0);
    for (int i = 0; i < n; ++i) {
        simulate_node_fast(s, i, H, 0, incoming[i], info.sims[i]);
        if (s.nodes[i].owner == 1 && s.nodes[i].troops > 0) {
            bool ok0 = true;
            for (int t = 1; t <= H; ++t) {
                if (info.sims[i][t].owner != 1) { ok0 = false; break; }
            }
            if (ok0) {
                int lo = 0, hi = s.nodes[i].troops, ans = 0;
                std::vector<SimResult> tmp;
                while (lo <= hi) {
                    int mid = lo + (hi - lo) / 2;
                    simulate_node_fast(s, i, H, mid, incoming[i], tmp);
                    bool ok = true;
                    for (int t = 1; t <= H; ++t) {
                        if (tmp[t].owner != 1) { ok = false; break; }
                    }
                    if (ok) { ans = mid; lo = mid + 1; }
                    else { hi = mid - 1; }
                }
                info.avail[i] = ans;
            }
        }
    }

    info.dist_to_enemy.assign(n, 999);
    info.dist_to_us.assign(n, 999);
    for (int i = 0; i < n; ++i) {
        for (int j = 0; j < n; ++j) {
            if (s.nodes[j].owner == 2) info.dist_to_enemy[i] = std::min(info.dist_to_enemy[i], s.dist[i][j]);
            if (s.nodes[j].owner == 1) info.dist_to_us[i] = std::min(info.dist_to_us[i], s.dist[i][j]);
        }
    }

    info.threat.assign(n, 0);
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner != 1) continue;
        int max_th = 0;
        for (int e = 0; e < n; ++e) {
            if (s.nodes[e].owner == 2 && s.dist[e][i] <= 6) {
                int th = s.nodes[e].troops - s.nodes[i].growth * s.dist[e][i];
                if (th > max_th) max_th = th;
            }
        }
        info.threat[i] = std::max(0, max_th);
    }

    return info;
}

inline std::vector<Order> generate_orders(const State& s, const PrecomputedInfo& info, const PolicyParams& p) {
    const int n = info.n;
    const int rem_turns = info.rem_turns;
    const int horizon = info.horizon;
    if (rem_turns <= 0) return {};

    std::vector<int> avail = info.avail;
    std::vector<int> def_reserve(n, 0);
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner == 1) {
            def_reserve[i] = std::min(avail[i] / 2, std::min(static_cast<int>(info.threat[i] * p.reserve_scale), 30));
        }
    }

    std::vector<int> planned_in(n, 0);
    std::vector<Order> orders;

    auto add_order = [&](int from, int to, int troops) {
        if (orders.size() >= 1000) return;
        if (from < 0 || from >= n || to < 0 || to >= n) return;
        if (from == to || troops <= 0) return;
        if (s.nodes[from].owner != 1) return;
        if (troops > avail[from]) return;
        avail[from] -= troops;
        def_reserve[from] = std::min(def_reserve[from], avail[from]);
        planned_in[to] += troops;
        orders.push_back({from, to, troops});
    };

    // 1. Defend friendly nodes predicted to be lost to in-flight fleets
    for (int j = 0; j < n; ++j) {
        if (s.nodes[j].owner != 1) continue;
        int loss_turn = -1;
        for (int t = 1; t <= horizon; ++t) {
            if (info.sims[j][t].owner != 1) { loss_turn = t; break; }
        }
        if (loss_turn == -1) continue;

        int need = info.sims[j][loss_turn].troops + 1 - planned_in[j];
        if (need <= 0) continue;

        std::vector<std::pair<int, int>> helpers;
        int total_can_save = 0;
        for (int i = 0; i < n; ++i) {
            if (i == j || avail[i] <= 0) continue;
            int d = s.dist[i][j];
            if (d <= loss_turn) {
                helpers.push_back({d, i});
                total_can_save += avail[i];
            }
        }
        if (total_can_save >= need) {
            std::sort(helpers.begin(), helpers.end());
            for (auto [d, i] : helpers) {
                if (need <= 0) break;
                int send = std::min(avail[i], need);
                add_order(i, j, send);
                need -= send;
            }
        } else {
            int recap_turn = loss_turn + 1;
            if (recap_turn <= horizon) {
                int recap_need = info.sims[j][recap_turn].troops + 1 - planned_in[j];
                std::vector<std::pair<int, int>> recappers;
                int total_recap = 0;
                for (int i = 0; i < n; ++i) {
                    if (i == j || avail[i] <= 0) continue;
                    if (s.dist[i][j] == recap_turn) {
                        recappers.push_back({recap_turn, i});
                        total_recap += avail[i];
                    }
                }
                if (total_recap >= recap_need && recap_need > 0) {
                    for (auto [d, i] : recappers) {
                        if (recap_need <= 0) break;
                        int send = std::min(avail[i], recap_need);
                        add_order(i, j, send);
                        recap_need -= send;
                    }
                }
            }
        }
    }

    std::vector<int> reserved(n, 0);
    auto free_troops = [&](int i, bool ignore_reserve) -> int {
        int res = ignore_reserve ? 0 : def_reserve[i];
        return std::max(0, avail[i] - std::max(res, reserved[i]));
    };

    // 2. Snipe neutrals being cleared by enemy
    for (int j = 0; j < n; ++j) {
        if (s.nodes[j].owner != 0) continue;
        int enemy_cap_t = -1;
        for (int t = 1; t <= horizon; ++t) {
            if (info.sims[j][t].owner == 2) { enemy_cap_t = t; break; }
            if (info.sims[j][t].owner == 1) { enemy_cap_t = -1; break; }
        }
        if (enemy_cap_t == -1) continue;
        int snipe_t = enemy_cap_t + 1;
        if (snipe_t > horizon || snipe_t > rem_turns) continue;
        if (info.dist_to_us[j] > info.dist_to_enemy[j] + 4) continue;

        int need = info.sims[j][snipe_t].troops + 1 - planned_in[j];
        if (need <= 0) continue;

        int can_send = 0;
        std::vector<int> senders;
        for (int i = 0; i < n; ++i) {
            int f = free_troops(i, false);
            if (f > 0 && s.dist[i][j] == snipe_t) {
                can_send += f;
                senders.push_back(i);
            }
        }
        if (can_send >= need) {
            for (int i : senders) {
                if (need <= 0) break;
                int send = std::min(free_troops(i, false), need);
                add_order(i, j, send);
                need -= send;
            }
        }
    }

    // 3. Coordinated Captures
    for (int iter = 0; iter < 45 && orders.size() < 1000; ++iter) {
        double best_score = 0.0;
        int best_target = -1, best_T = -1, best_cost = 0;
        bool best_ignore_res = false;

        for (int j = 0; j < n; ++j) {
            if (info.sims[j][horizon].owner == 1) continue;
            if (s.nodes[j].owner == 0 && planned_in[j] > s.nodes[j].troops) continue;

            bool enemy_clearing = false;
            if (s.nodes[j].owner == 0) {
                for (int t = 1; t <= horizon; ++t) {
                    if (info.sims[j][t].owner == 2) { enemy_clearing = true; break; }
                }
            }
            if (enemy_clearing) continue;

            int min_other_en = 999;
            for (int e = 0; e < n; ++e) {
                if (e != j && s.nodes[e].owner == 2) min_other_en = std::min(min_other_en, s.dist[e][j]);
            }

            int max_T = std::min(15, rem_turns);
            for (int T = 2; T <= max_T; ++T) {
                int t_arr = std::min(T, horizon);
                int pred_owner = info.sims[j][t_arr].owner;
                if (pred_owner == 1) continue;
                if (pred_owner == 2 && T > min_other_en + 2 && rem_turns > 16) continue;

                int base_need = info.sims[j][t_arr].troops + 1 - planned_in[j];
                if (base_need <= 0) continue;

                int reinf_buf = 0;
                if (pred_owner == 2) {
                    for (int e = 0; e < n; ++e) {
                        if (e != j && s.nodes[e].owner == 2 && s.dist[e][j] < T) {
                            reinf_buf += static_cast<int>(s.nodes[e].troops * p.reinf_factor);
                        }
                    }
                    reinf_buf = std::min(reinf_buf, 45);
                }
                int need = base_need + reinf_buf;

                bool ignore_res = (T <= 5 && pred_owner == 2);
                int total_avail = 0;
                for (int i = 0; i < n; ++i) {
                    int f = free_troops(i, ignore_res);
                    if (f > 0 && i != j && s.dist[i][j] <= T) total_avail += f;
                }
                if (total_avail < need) continue;

                int eff_rem = rem_turns - T;
                double val = 0.0;
                if (pred_owner == 0) {
                    double gain = 1.0 * s.nodes[j].growth * eff_rem - base_need * 1.1;
                    if (gain <= 0) continue;
                    val = gain;
                    if (info.dist_to_us[j] < info.dist_to_enemy[j]) val *= 1.25;
                } else {
                    if (eff_rem <= 0) continue;
                    val = p.enemy_attack_bias * 2.0 * s.nodes[j].growth * eff_rem + 0.35 * base_need;
                }

                double score = val / (need + 6.0) / (T + 2.0);
                if (score > best_score) {
                    best_score = score;
                    best_target = j;
                    best_T = T;
                    best_cost = base_need + (pred_owner == 2 ? reinf_buf / 2 : 0);
                    best_ignore_res = ignore_res;
                }
            }
        }

        if (best_target == -1) break;

        int j = best_target, T = best_T, need = best_cost;
        int closer_avail = 0;
        for (int i = 0; i < n; ++i) {
            int f = free_troops(i, best_ignore_res);
            if (f > 0 && i != j && s.dist[i][j] < T) closer_avail += f;
        }
        int needed_from_T = std::max(0, need - closer_avail);
        for (int i = 0; i < n && needed_from_T > 0; ++i) {
            int f = free_troops(i, best_ignore_res);
            if (f > 0 && i != j && s.dist[i][j] == T) {
                int send = std::min(f, needed_from_T);
                add_order(i, j, send);
                needed_from_T -= send;
                need -= send;
            }
        }
        for (int i = 0; i < n && need > 0; ++i) {
            int f = free_troops(i, best_ignore_res);
            if (f > 0 && i != j && s.dist[i][j] < T) {
                int res = std::min(f, need);
                reserved[i] += res;
                need -= res;
            }
        }
        planned_in[j] += (best_cost - need);
    }

    // 4. Urgency-based Frontline Flow
    std::vector<double> urgency(n, -1e9);
    for (int k = 0; k < n; ++k) {
        if (s.nodes[k].owner != 1) continue;
        double def_need = std::max(0, info.threat[k] - s.nodes[k].troops);
        urgency[k] = def_need * 2.0 + std::max(0, 12 - info.dist_to_enemy[k]) * 5.0 + s.nodes[k].growth * 1.5;
    }

    for (int i = 0; i < n; ++i) {
        int f = free_troops(i, false);
        if (f <= 2 || orders.size() >= 1000) continue;
        if (info.threat[i] > s.nodes[i].troops) continue;

        int best_relay = -1;
        double best_gain = 0.0;
        for (int k = 0; k < n; ++k) {
            if (k == i || s.nodes[k].owner != 1 || s.dist[i][k] > 8) continue;
            if (info.dist_to_enemy[k] <= info.dist_to_enemy[i] && urgency[k] > urgency[i] + 5.0) {
                double gain = (urgency[k] - urgency[i]) / (s.dist[i][k] + 1.0);
                if (gain > best_gain) {
                    best_gain = gain;
                    best_relay = k;
                }
            }
        }
        if (best_relay != -1) add_order(i, best_relay, f);
    }

    return orders;
}

inline double evaluate_state(const State& s) {
    int res = result(s);
    if (res == 1) return 1e9;
    if (res == 2) return -1e9;
    if (res == 3) return 0.0;

    long long tr[3] = {0, 0, 0};
    long long gr[3] = {0, 0, 0};
    for (const auto& nd : s.nodes) {
        tr[nd.owner] += nd.troops;
        if (nd.owner) gr[nd.owner] += nd.growth;
    }
    for (const auto& f : s.fleets) {
        tr[f.owner] += f.troops;
    }
    int rem = std::max(0, s.max_turns - s.turn + 1);
    double gr_weight = std::min(16.0, 0.75 * rem);
    return static_cast<double>(tr[1] - tr[2]) + gr_weight * static_cast<double>(gr[1] - gr[2]);
}

} // namespace

std::vector<Order> decide(const State& s) {
    const auto start_tp = std::chrono::steady_clock::now();
    const PrecomputedInfo info = precompute(s);
    if (info.rem_turns <= 0) return {};

    const std::vector<PolicyParams> cands = {
        {0.50, 0.40, 1.00}, // v4 baseline
        {0.65, 0.50, 0.95}, // Defensive
        {0.35, 0.30, 1.25}, // Proactive
        {0.45, 0.35, 1.45}, // Enemy-biased
    };

    std::vector<std::vector<Order>> cand_orders;
    cand_orders.reserve(cands.size());
    for (const auto& p : cands) {
        cand_orders.push_back(generate_orders(s, info, p));
    }

    std::vector<int> unique_idx;
    for (int i = 0; i < static_cast<int>(cand_orders.size()); ++i) {
        bool dup = false;
        for (int u : unique_idx) {
            if (cand_orders[i].size() == cand_orders[u].size()) {
                bool same = true;
                for (size_t k = 0; k < cand_orders[i].size(); ++k) {
                    if (cand_orders[i][k].from != cand_orders[u][k].from ||
                        cand_orders[i][k].to != cand_orders[u][k].to ||
                        cand_orders[i][k].troops != cand_orders[u][k].troops) {
                        same = false;
                        break;
                    }
                }
                if (same) { dup = true; break; }
            }
        }
        if (!dup) unique_idx.push_back(i);
    }

    if (unique_idx.size() == 1) {
        return cand_orders[unique_idx[0]];
    }

    const int rollout_H = std::min(10, info.rem_turns);
    const PolicyParams default_p{0.50, 0.40, 1.00};
    const PolicyParams enemy_p{0.40, 0.35, 1.25};

    int best_idx = unique_idx[0];
    double best_eval = -1e18;

    for (int idx : unique_idx) {
        auto elapsed_ms = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - start_tp).count();
        if (elapsed_ms >= 20) break;

        State sim_s = s;
        {
            State flipped = flip(sim_s);
            PrecomputedInfo en_info = precompute(flipped);
            auto en_orders = generate_orders(flipped, en_info, enemy_p);
            sim_s = step(sim_s, cand_orders[idx], en_orders);
        }
        for (int rt = 1; rt < rollout_H; ++rt) {
            if (result(sim_s) != 0) break;
            PrecomputedInfo my_info = precompute(sim_s);
            auto my_orders = generate_orders(sim_s, my_info, default_p);
            State flipped = flip(sim_s);
            PrecomputedInfo en_info = precompute(flipped);
            auto en_orders = generate_orders(flipped, en_info, enemy_p);
            sim_s = step(sim_s, my_orders, en_orders);
        }

        double ev = evaluate_state(sim_s);
        if (ev > best_eval) {
            best_eval = ev;
            best_idx = idx;
        }
    }

    return cand_orders[best_idx];
}

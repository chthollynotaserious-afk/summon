#include "engine.hpp"

namespace {
constexpr int MaxNodes = 24;
constexpr int Travel = 20;
struct Position { int owner, troops; };
using Wave = std::array<int, 3>;
using Timeline = std::array<Wave, Travel + 1>;

Position settleNode(Position node, int growth, Wave wave) {
    if (node.owner) node.troops += growth;
    wave[node.owner] += node.troops;
    int leader = 0;
    for (int side = 1; side < 3; ++side)
        if (wave[side] > wave[leader]) leader = side;
    int second = 0;
    for (int side = 0; side < 3; ++side)
        if (side != leader) second = std::max(second, wave[side]);
    if (second == wave[leader]) return {node.owner, 0};
    return {leader, wave[leader] - second};
}

class Planner {
    const State& state;
    const int count, horizon;
    std::array<Timeline, MaxNodes> incoming{};
    std::array<int, MaxNodes> stock{}, reserve{}, enemyDistance{};
    std::vector<Order> orders;

    Position forecast(int node, int time, int added = 0, int arrival = 0) const {
        const auto& site = state.nodes[node];
        Position position{site.owner, stock[node]};
        for (int tick = 1; tick <= time; ++tick) {
            Wave wave = incoming[node][tick];
            if (tick == arrival) wave[1] += added;
            position = settleNode(position, site.growth, wave);
        }
        return position;
    }

    int available(int node) const {
        return std::max(0, stock[node] - reserve[node]);
    }

    void send(int from, int to, int troops) {
        if (from < 0 || from >= count || to < 0 || to >= count ||
            state.nodes[from].owner != 1 || from == to || troops <= 0 ||
            troops > stock[from] || orders.size() >= 1000) return;
        stock[from] -= troops;
        incoming[to][state.dist[from][to]][1] += troops;
        orders.push_back({from, to, troops});
    }

    void defend() {
        for (int node = 0; node < count; ++node) {
            const auto& site = state.nodes[node];
            if (site.owner != 1) continue;
            int threat = 0;
            for (int tick = 1; tick <= horizon; ++tick) {
                threat += incoming[node][tick][2] - incoming[node][tick][1] - site.growth;
                reserve[node] = std::max(reserve[node], threat);
            }
            const int distance = enemyDistance[node];
            if (distance <= 8)
                reserve[node] = std::max(reserve[node], site.growth * (9 - distance) / 3);
        }
        for (int node = 0; node < count; ++node) {
            if (state.nodes[node].owner != 1) continue;
            int balance = stock[node];
            for (int tick = 1; tick <= horizon; ++tick) {
                balance += state.nodes[node].growth + incoming[node][tick][1] -
                           incoming[node][tick][2];
                if (balance >= 0) continue;
                for (int distance = tick; distance >= 2 && balance < 0; --distance) {
                    for (int source = 0; source < count && balance < 0; ++source) {
                        if (state.nodes[source].owner != 1 ||
                            state.dist[source][node] != distance) continue;
                        const int amount = std::min(-balance, available(source));
                        send(source, node, amount);
                        balance += amount;
                    }
                }
                if (balance < 0) break;
            }
        }
    }

    double localPressure(int node, int radius) const {
        double weighted = 0;
        for (int source = 0; source < count; ++source) {
            const int leg = state.dist[source][node];
            if (state.nodes[source].owner != 2 || leg == 0 || leg > radius) continue;
            const auto& site = state.nodes[source];
            double accessible = site.troops + 2 * site.growth;
            for (int tick = 1; tick <= leg; ++tick)
                accessible += (incoming[source][tick][2] - incoming[source][tick][1]) * 0.60;
            weighted += std::max(0.0, accessible) * (radius + 1 - leg) / radius;
        }
        return weighted;
    }

    void opening() {
        int home = -1, opponent = -1;
        for (int node = 0; node < count; ++node) {
            if (state.nodes[node].owner == 1) home = node;
            if (state.nodes[node].owner == 2) opponent = node;
        }
        if (home < 0 || opponent < 0) return;
        const int budget = std::min(100, stock[home]);
        std::array<double, 101> value{};
        std::array<unsigned, 101> choices{};
        for (int node = 0; node < count; ++node) {
            const auto& site = state.nodes[node];
            if (site.owner != 0) continue;
            const int leg = state.dist[home][node];
            const int rival = state.dist[opponent][node];
            if (leg > rival + 1) continue;
            const int amount = site.troops + 1 + (leg == rival ? 2 : 0);
            double reach = 0;
            for (int next = 0; next < count; ++next) {
                if (next == node || state.nodes[next].owner != 0) continue;
                const int extension = state.dist[node][next];
                const int direct = state.dist[home][next];
                if (extension + 2 < direct)
                    reach += (direct - extension) * state.nodes[next].growth /
                        (10.0 + state.nodes[next].troops);
            }
            const double benefit = site.growth * (26.0 - leg * 1.45) +
                                  reach * 1.2 + (leg >= rival - 2 ? 5.0 : 0.0);
            for (int capacity = budget; capacity >= amount; --capacity) {
                const double candidate = value[capacity - amount] + benefit;
                if (candidate <= value[capacity]) continue;
                value[capacity] = candidate;
                choices[capacity] = choices[capacity - amount] | (1u << node);
            }
        }
        for (int node = 0; node < count; ++node)
            if (choices[budget] & (1u << node))
                send(home, node, state.nodes[node].troops + 1 +
                     (state.dist[home][node] == state.dist[opponent][node] ? 2 : 0));
    }

    void breakthrough() {
        if (state.turn < 38 || horizon < 4) return;
        int income[3]{};
        int army[3]{};
        for (const auto& node : state.nodes) {
            income[node.owner] += node.growth;
            army[node.owner] += node.troops;
        }
        for (const auto& fleet : state.fleets) army[fleet.owner] += fleet.troops;
        const int remaining = state.max_turns - state.turn;
        if (army[1] - army[2] + (income[1] - income[2]) * remaining >= 0) return;

        int target = -1;
        std::array<int, MaxNodes> best{};
        double bestScore = 0;
        for (int node = 0; node < count; ++node) {
            if (state.nodes[node].owner == 1) continue;
            for (int eta = 2; eta <= horizon && eta + 3 < remaining; ++eta) {
                const auto result = forecast(node, eta);
                if (result.owner == 1) continue;
                int needed = result.troops + 1;
                for (int enemy = 0; enemy < count; ++enemy) {
                    const int leg = state.dist[enemy][node];
                    if (state.nodes[enemy].owner != 2 || !leg || leg >= eta) continue;
                    const auto reply = forecast(enemy, eta - leg);
                    if (reply.owner == 2)
                        needed += (reply.troops + 2 * state.nodes[enemy].growth) *
                                  (eta - leg + 2) / (eta + 2);
                }
                needed += 2 * state.nodes[node].growth;
                std::array<int, MaxNodes> packet{};
                int shortage = needed;
                double cost = 0;
                Timeline simulation = incoming[node];
                for (int distance = eta; distance >= 2 && shortage > 0; --distance) {
                    for (int source = 0; source < count && shortage > 0; ++source) {
                        if (state.nodes[source].owner != 1 ||
                            state.dist[source][node] != distance) continue;
                        const int floor = std::max(reserve[source],
                            static_cast<int>(localPressure(source, 6) * 0.45));
                        const int amount = std::min(shortage, std::max(0, stock[source] - floor));
                        packet[source] = amount;
                        shortage -= amount;
                        cost += amount * (1.0 + 0.06 * distance);
                        simulation[distance][1] += amount;
                    }
                }
                if (shortage) continue;
                Position after{state.nodes[node].owner, stock[node]};
                for (int tick = 1; tick <= std::min(horizon, eta + 4); ++tick)
                    after = settleNode(after, state.nodes[node].growth, simulation[tick]);
                if (after.owner != 1) continue;
                const double score = state.nodes[node].growth * (result.owner == 2 ? 1.8 : 1.0) /
                                     ((eta + 2) * (24.0 + cost));
                if (score > bestScore) {
                    bestScore = score;
                    target = node;
                    best = packet;
                }
            }
        }
        if (target >= 0)
            for (int source = 0; source < count; ++source)
                if (best[source]) send(source, target, best[source]);
    }

    void campaign() {
        int production[3]{};
        int force[3]{};
        for (const auto& site : state.nodes) {
            production[site.owner] += site.growth;
            force[site.owner] += site.troops;
        }
        for (const auto& fleet : state.fleets) force[fleet.owner] += fleet.troops;
        const bool advantage = (force[1] - force[2]) +
            (production[1] - production[2]) * std::min(30, state.max_turns - state.turn) > 25;

        std::array<int, MaxNodes> minimum{};
        std::array<double, MaxNodes> danger{};
        for (int node = 0; node < count; ++node) {
            if (state.nodes[node].owner != 1) continue;
            danger[node] = localPressure(node, 10);
            const int backed = std::max(0, forecast(node, std::min(5, horizon)).troops -
                stock[node] - state.nodes[node].growth * 3);
            if (state.turn > 5)
                minimum[node] = std::max(0, static_cast<int>(danger[node] * 0.88) - backed);
            reserve[node] = std::max(reserve[node], minimum[node]);
        }

        std::array<bool, MaxNodes> used{};
        for (int action = 0; action < count; ++action) {
            double best = 0;
            int target = -1, deadline = 0, amount = 0;
            for (int node = 0; node < count; ++node) {
                if (used[node] || state.nodes[node].owner == 1) continue;
                const auto& site = state.nodes[node];
                if (site.owner == 2 && state.turn < 7) continue;
                for (int tick = 2; tick <= horizon && tick < state.max_turns - state.turn; ++tick) {
                    const auto existing = forecast(node, tick);
                    if (existing.owner == 1) continue;
                    const auto previous = forecast(node, tick - 1);
                    Wave wave = incoming[node][tick];
                    wave[previous.owner] += previous.troops + (previous.owner ? site.growth : 0);
                    const int need = std::max(wave[0], wave[2]) - wave[1] + 1;
                    if (need <= 0) continue;
                    int support = 0;
                    for (int source = 0; source < count; ++source)
                        if (state.nodes[source].owner == 1 && state.dist[source][node] <= tick)
                            support += available(source);
                    if (support < need) continue;

                    const int netDanger = static_cast<int>(localPressure(node, std::min(12, tick + 3))
                        * (advantage ? 0.8 : 0.45));
                    int desired = need + netDanger;
                    if (site.owner == 2) desired += site.growth * (advantage ? 3 : 1);
                    if (desired > support) continue;
                    if (forecast(node, std::min(horizon, tick + 4), desired, tick).owner != 1)
                        continue;
                    double score = site.growth *
                        (previous.owner == 2 ? (advantage ? 0.8 : 1.35) : 1.0) /
                        ((2.0 + tick) * (11.0 + need + netDanger * 0.35));
                    if (state.turn <= 5 && enemyDistance[node] + 1 < tick) score *= 0.65;
                    if (forecast(node, horizon).owner == 1) score *= 0.30;
                    if (score > best) {
                        best = score;
                        target = node;
                        deadline = tick;
                        amount = desired;
                    }
                }
            }
            if (target < 0) break;
            used[target] = true;
            std::array<int, MaxNodes> packet{};
            Timeline timeline = incoming[target];
            for (int tick = deadline; tick >= 2 && amount > 0; --tick)
                for (int source = 0; source < count && amount > 0; ++source)
                    if (state.nodes[source].owner == 1 && state.dist[source][target] == tick) {
                        packet[source] = std::min(amount, available(source));
                        timeline[tick][1] += packet[source];
                        amount -= packet[source];
                    }
            auto position = Position{state.nodes[target].owner, stock[target]};
            for (int tick = 1; tick <= std::min(horizon, deadline + 4); ++tick)
                position = settleNode(position, state.nodes[target].growth, timeline[tick]);
            if (position.owner != 1) continue;
            for (int source = 0; source < count; ++source)
                if (packet[source]) send(source, target, packet[source]);
        }

        for (int source = 0; source < count; ++source) {
            if (state.nodes[source].owner != 1 || available(source) < state.nodes[source].growth)
                continue;
            int goal = -1, amount = 0;
            double best = 0;
            for (int node = 0; node < count; ++node) {
                const int leg = state.dist[source][node];
                if (state.nodes[node].owner != 1 || leg == 0 || leg > horizon ||
                    enemyDistance[node] >= enemyDistance[source] + (danger[source] > 10 ? 3 : 0))
                    continue;
                const auto projected = forecast(node, leg);
                if (projected.owner != 1) continue;
                const double need = danger[node] * 1.25 + state.nodes[node].growth * 3 -
                                    projected.troops;
                const double score = need / (2 + leg);
                if (score > best) {
                    best = score;
                    goal = node;
                    amount = std::min(available(source), static_cast<int>(need));
                }
            }
            if (goal >= 0) send(source, goal, amount);
        }
    }

public:
    explicit Planner(const State& s) : state(s), count(static_cast<int>(s.nodes.size())),
        horizon(std::min(Travel, s.max_turns - s.turn + 1)) {
        for (const auto& fleet : s.fleets)
            incoming[fleet.to][fleet.turns_left][fleet.owner] += fleet.troops;
        for (int node = 0; node < count; ++node) {
            stock[node] = s.nodes[node].troops;
            enemyDistance[node] = Travel + 1;
            for (int opponent = 0; opponent < count; ++opponent)
                if (s.nodes[opponent].owner == 2)
                    enemyDistance[node] = std::min(enemyDistance[node], s.dist[node][opponent]);
        }
    }

    std::vector<Order> run() {
        if (state.turn == 1) {
            opening();
            return orders;
        }
        defend();
        breakthrough();
        campaign();

        return orders;
    }
};
}

std::vector<Order> decide(const State& s) {
    return Planner(s).run();
}






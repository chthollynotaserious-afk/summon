#include "engine.hpp"

#include <limits>

namespace {
constexpr int mapSize = 24;
constexpr int maxTravel = 20;
constexpr int observations = 6;

struct RecentRoutes {
    int sample[observations][mapSize][mapSize]{};

    void observe(const State& state) {
        if (state.turn == 1) {
            *this = {};
            return;
        }
        auto& latest = sample[(state.turn - 2) % observations];
        for (auto& row : latest) std::fill(std::begin(row), std::end(row), 0);
        for (const Fleet& fleet : state.fleets)
            if (fleet.owner == 2 && fleet.turns_left == state.dist[fleet.from][fleet.to] - 1)
                latest[fleet.from][fleet.to] += fleet.troops;
    }

    int rate(int source, int target, int turn) const {
        const int count = std::min(observations, turn - 1);
        int nonzero = 0;
        int total = 0;
        for (int ago = 0; ago < count; ++ago) {
            int amount = sample[(turn - 2 - ago) % observations][source][target];
            nonzero += amount > 0;
            total += amount;
        }
        return nonzero >= 2 && nonzero * 2 >= count ? (total + count / 2) / count : 0;
    }
};

struct Settlement {
    int owner = 0;
    int troops = 0;
    int toCapture = 1;
    int excessOnCapture = 0;
};

Settlement settle(int owner, int garrison, int friends, int enemies) {
    const int friendly = friends + (owner == 1 ? garrison : 0);
    const int rival = enemies + (owner == 2 ? garrison : 0);
    const int neutral = owner == 0 ? garrison : 0;
    int threshold = std::max(rival, neutral);
    int sums[3]{neutral, friendly, rival};
    int winner = static_cast<int>(std::max_element(sums, sums + 3) - sums);
    int margin = sums[winner] - std::max(sums[(winner + 1) % 3], sums[(winner + 2) % 3]);
    return {margin ? winner : owner, margin,
            std::max(0, threshold - friendly + (owner == 1 ? 0 : 1)), friendly - threshold};
}

struct Plan {
    int destination = -1;
    double value = 0;
    int sent[mapSize]{};
};

struct Campaign {
    const State& state;
    const int size;
    const int remaining;
    const int horizon;
    int stock[mapSize]{};
    int hard[mapSize]{};
    int caution[mapSize]{};
    int nearestFoe[mapSize]{};
    int known[mapSize][maxTravel + 1][3]{};
    int estimated[mapSize][maxTravel + 1]{};
    int leaving[mapSize][maxTravel + 1]{};
    int reaction[mapSize][maxTravel + 1]{};
    Settlement fixed[mapSize][maxTravel + 1]{};
    Settlement trend[mapSize][maxTravel + 1]{};
    std::array<int, mapSize> donors[mapSize]{};
    std::vector<Order> orders;

    Campaign(const State& input, const RecentRoutes& routes)
        : state(input), size(static_cast<int>(input.nodes.size())),
          remaining(input.max_turns - input.turn + 1), horizon(std::min(maxTravel, remaining)) {
        for (int i = 0; i < size; ++i) {
            stock[i] = state.nodes[i].troops;
            nearestFoe[i] = 22;
            for (int j = 0; j < size; ++j) {
                donors[i][j] = j;
                if (state.nodes[j].owner == 2)
                    nearestFoe[i] = std::min(nearestFoe[i], state.dist[i][j]);
            }
            std::sort(donors[i].begin(), donors[i].begin() + size, [&](int a, int b) {
                return state.dist[i][a] < state.dist[i][b];
            });
        }
        for (const Fleet& fleet : state.fleets)
            if (fleet.turns_left <= horizon) known[fleet.to][fleet.turns_left][fleet.owner] += fleet.troops;

        // Extrapolate transfers only on recently repeated routes between rival positions.
        for (int source = 0; source < size; ++source) {
            if (state.nodes[source].owner != 2) continue;
            int rates[mapSize]{};
            for (int target = 0; target < size; ++target)
                if (source != target && state.nodes[target].owner == 2)
                    rates[target] = routes.rate(source, target, state.turn);
            int troops = stock[source];
            for (int time = 1; time <= horizon; ++time) {
                for (int index = 0; index < size; ++index) {
                    int target = donors[source][index];
                    int arrival = time + state.dist[source][target] - 1;
                    if (!rates[target] || arrival > horizon) continue;
                    int amount = std::min(troops, rates[target]);
                    estimated[target][arrival] += amount;
                    leaving[source][time] += amount;
                    troops -= amount;
                }
                troops += state.nodes[source].growth + known[source][time][2];
            }
        }
        for (int target = 0; target < size; ++target) {
            refresh(target);
            for (int time = 2; time <= horizon; ++time) {
                int pressure = 0;
                int delay = time - 1;
                for (int index = 0; index < size; ++index) {
                    int donor = donors[target][index];
                    int distance = state.dist[target][donor];
                    if (distance > time) break;
                    if (donor == target || state.nodes[donor].owner != 2) continue;
                    int room = delay - distance;
                    int stationed = std::max(0, stock[donor] - leaving[donor][1]);
                    // Returning fleets are less flexible than an uncommitted nearby garrison.
                    int flexible = stationed + std::max(0, room) * state.nodes[donor].growth / 2;
                    pressure += flexible * (room < 0 ? 2 : room <= 2 ? 6 : 4);
                }
                reaction[target][time] = pressure / 20;
            }
        }
    }

    void refresh(int target) {
        const Node& point = state.nodes[target];
        fixed[target][0] = trend[target][0] = {point.owner, stock[target], 0, 0};
        for (int time = 1; time <= horizon; ++time) {
            const Settlement old = fixed[target][time - 1];
            const Settlement projected = trend[target][time - 1];
            fixed[target][time] = settle(old.owner, old.troops + (old.owner ? point.growth : 0),
                                       known[target][time][1], known[target][time][2]);
            const int effective = std::max(0, projected.troops - (projected.owner == 2 ? leaving[target][time] : 0));
            trend[target][time] = settle(projected.owner, effective + (projected.owner ? point.growth : 0),
                                       known[target][time][1], known[target][time][2] + estimated[target][time]);
        }
    }

    int free(int node) const { return std::max(0, stock[node] - hard[node]); }
    int mobile(int node) const { return std::max(0, free(node) - caution[node]); }

    void send(int source, int target, int amount) {
        if (source < 0 || source >= size || target < 0 || target >= size) return;
        if (state.nodes[source].owner != 1 || source == target || amount <= 0 ||
            amount > stock[source] || orders.size() >= 1000) return;
        const int time = state.dist[source][target];
        if (time > horizon) return;
        stock[source] -= amount;
        known[target][time][1] += amount;
        orders.push_back({source, target, amount});
        refresh(source);
        refresh(target);
    }

    int minimumGarrison(int node) const {
        int running = 0;
        int minimum = 0;
        for (int time = 1; time <= horizon; ++time) {
            running += state.nodes[node].growth + known[node][time][1] - known[node][time][2];
            minimum = std::min(minimum, running);
        }
        return -minimum;
    }

    void takeCover() {
        std::array<int, mapSize> threatened{};
        int deadline[mapSize]{};
        int threatenedCount = 0;
        for (int node = 0; node < size; ++node) {
            if (state.nodes[node].owner != 1) continue;
            hard[node] = minimumGarrison(node);
            if (hard[node] <= stock[node]) continue;
            for (int time = 1; time <= horizon; ++time) {
                if (fixed[node][time].owner != 1) {
                    deadline[node] = time;
                    break;
                }
            }
            threatened[threatenedCount++] = node;
        }
        std::sort(threatened.begin(), threatened.begin() + threatenedCount, [&](int a, int b) {
            return 3 * state.nodes[a].growth - deadline[a] > 3 * state.nodes[b].growth - deadline[b];
        });

        for (int index = 0; index < threatenedCount; ++index) {
            int target = threatened[index];
            int planned[mapSize]{};
            int balance = stock[target];
            bool complete = true;
            for (int time = 1; time <= horizon; ++time) {
                balance += state.nodes[target].growth + known[target][time][1] - known[target][time][2];
                if (balance >= 0) continue;
                // Pivot to a counterattack if the arriving wave cannot be intercepted.
                for (int j = 1; j < size && balance < 0; ++j) {
                    int donor = donors[target][j];
                    if (state.dist[target][donor] > time) break;
                    if (state.nodes[donor].owner != 1) continue;
                    int amount = std::min(-balance, free(donor) - planned[donor]);
                    planned[donor] += amount;
                    balance += amount;
                }
                if (balance < 0) {
                    complete = false;
                    break;
                }
            }
            if (!complete) {
                hard[target] = 0;
                continue;
            }
            for (int donor = 0; donor < size; ++donor)
                if (planned[donor]) send(donor, target, planned[donor]);
            hard[target] = minimumGarrison(target);
        }

        // A nearby uncommitted enemy may launch before it appears in the visible fleets.
        for (int node = 0; node < size; ++node) {
            if (state.nodes[node].owner != 1 || nearestFoe[node] > 5 ||
                fixed[node][horizon].owner != 1 || remaining <= 2) continue;
            const int window = std::min(horizon, nearestFoe[node] + 1);
            int risk = reaction[node][window] - 2 * state.nodes[node].growth;
            caution[node] = std::min(free(node) / 2, std::clamp(risk, 0, 15));
        }
    }

    // Preserve troops at a position that cannot be reached by its allies before a nearby strike.
    void reserveForNearbyAttacks() {
        if (remaining <= 4) return;
        for (int point = 0; point < size; ++point) {
            if (state.nodes[point].owner != 1 || fixed[point][horizon].owner != 1) continue;
            int danger = 0;
            for (int index = 1; index < size; ++index) {
                int attacker = donors[point][index];
                int time = state.dist[point][attacker];
                if (time > std::min(horizon, 6)) break;
                if (state.nodes[attacker].owner != 2) continue;
                int enemyTroops = std::max(0, stock[attacker] - leaving[attacker][1] / 2);
                if (enemyTroops < 14) continue;
                int help = 0;
                for (int ally = 0; ally < size; ++ally) {
                    if (state.nodes[ally].owner == 1 && ally != point && state.dist[point][ally] < time)
                        help += free(ally) / 2;
                }
                int coverage = std::max(0, fixed[point][time].troops - stock[point]) + help;
                danger = std::max(danger, (enemyTroops - coverage) * 3 / 5);
            }
            caution[point] = std::max(caution[point], std::min(free(point), danger));
        }
    }

    int captureCost(int target, int time, bool useTrend) const {
        const auto& predictions = useTrend ? trend[target] : fixed[target];
        const Settlement impact = predictions[time];
        int need = impact.toCapture;
        int margin = impact.excessOnCapture + need;
        int hold = std::min(horizon, time + 5);
        for (int after = time + 1; after <= hold; ++after) {
            margin += state.nodes[target].growth + known[target][after][1] - known[target][after][2]
                    - (useTrend ? estimated[target][after] : 0);
            if (margin < 0) {
                need -= margin;
                margin = 0;
            }
        }
        return need;
    }

    bool captures(const Plan& plan, int at, bool useTrend) const {
        const int target = plan.destination;
        int added[maxTravel + 1]{};
        for (int donor = 0; donor < size; ++donor)
            if (plan.sent[donor]) added[state.dist[donor][target]] += plan.sent[donor];
        const Node& point = state.nodes[target];
        Settlement position{point.owner, stock[target], 0, 0};
        const int cutoff = std::min(horizon, at + 4);
        for (int time = 1; time <= cutoff; ++time) {
            int departure = useTrend && position.owner == 2 ? leaving[target][time] : 0;
            int garrison = std::max(0, position.troops - departure) + (position.owner ? point.growth : 0);
            int scheduled = known[target][time][2] + (useTrend ? estimated[target][time] : 0);
            position = settle(position.owner, garrison, known[target][time][1] + added[time], scheduled);
            if (time >= at && position.owner != 1) return false;
        }
        return true;
    }

    void campaign() {
        bool used[mapSize]{};
        int growth[3]{};
        for (const auto& point : state.nodes) growth[point.owner] += point.growth;
        for (int round = 0; round < size; ++round) {
            Plan best;
            for (int target = 0; target < size; ++target) {
                const Node& point = state.nodes[target];
                if (used[target] || point.owner == 1 || fixed[target][horizon].owner == 1) continue;
                int earliest = horizon + 1;
                for (int j = 1; j < size; ++j) {
                    int source = donors[target][j];
                    if (state.nodes[source].owner == 1 && mobile(source)) {
                        earliest = state.dist[source][target];
                        break;
                    }
                }
                for (int time = earliest; time <= horizon && time + 1 < remaining; ++time) {
                    const Settlement before = fixed[target][time - 1];
                    const bool neutral = before.owner == 0;
                    const int exact = captureCost(target, time, false);
                    const int expect = captureCost(target, time, true);
                    if (!exact && !expect) continue;
                    int base = std::max((exact * 4 + 4) / 5, expect);
                    const bool contested = nearestFoe[target] <= time + 2;
                    int flex = reaction[target][time];
                    if (neutral) {
                        flex /= 3;
                        if (point.owner == 0 && time < nearestFoe[target]) flex = 0;
                    }
                    if (growth[1] + 5 < growth[2]) flex = flex * 3 / 4;
                    int padding = neutral ? (contested && state.turn > 2 ? point.growth : 0) : point.growth + 2;
                    int need = std::max(1, base + flex + padding);
                    int reach = 0;
                    int candidates[mapSize]{};
                    int number = 0;
                    int window = neutral ? 1 : 3;
                    for (int j = 1; j < size; ++j) {
                        int source = donors[target][j];
                        int travel = state.dist[source][target];
                        if (travel > time) break;
                        if (travel < time - window || state.nodes[source].owner != 1 || !mobile(source)) continue;
                        candidates[number++] = source;
                        reach += mobile(source);
                    }
                    if (reach < need || (neutral && (remaining - time) * point.growth <= exact)) continue;

                    const double effect = std::min(30, remaining - time) * (point.growth + 0.6);
                    const double totalValue = effect * (neutral ? 1.0 : 1.68);
                    const double waste = (neutral ? exact * 0.90 : exact * 0.15) + need * 0.30;
                    double merit = totalValue / ((time + 3.0) * (15 + waste));
                    if (neutral && contested) merit *= 1.18;
                    if (neutral && nearestFoe[target] + 3 < time) merit *= 0.8;
                    if (!neutral && growth[1] > growth[2] + 7 && remaining < 40) merit *= 0.72;
                    if (merit <= best.value) continue;
                    Plan candidate;
                    candidate.destination = target;
                    candidate.value = merit;
                    // The latest arrivals are most useful against a neutral still changing hands.
                    for (int i = number - 1; i >= 0 && need; --i) {
                        int source = candidates[i];
                        int amount = std::min(need, mobile(source));
                        candidate.sent[source] = amount;
                        need -= amount;
                    }
                    if (captures(candidate, time, true)) best = candidate;
                }
            }
            if (best.destination < 0) break;
            used[best.destination] = true;
            for (int a = 0; a < size; ++a)
                if (best.sent[a]) send(a, best.destination, best.sent[a]);
        }
    }

    // Reserve future departures so multiple donors can reach a neutral on the same turn.
    void coordinateExpansion() {
        struct Donor {
            int source;
            int wait;
            int capacity;
            double cost;
        };
        int promised[mapSize][maxTravel + 1]{};
        int reservedForLater[mapSize]{};
        bool targeted[mapSize]{};
        double support[mapSize][3]{};
        int influence[3]{};
        for (const Node& point : state.nodes) influence[point.owner] += point.growth;
        for (int target = 0; target < size; ++target) {
            for (int node = 0; node < size; ++node) {
                const Node& point = state.nodes[node];
                if (!point.owner || node == target) continue;
                double proximity = 2.0 + state.dist[node][target];
                support[target][point.owner] += point.growth / (proximity * proximity);
            }
        }
        for (int round = 0; round < 7; ++round) {
            int available[mapSize][maxTravel + 1]{};
            for (int source = 0; source < size; ++source) {
                if (state.nodes[source].owner != 1) continue;
                int cumulative[maxTravel + 1]{};
                for (int time = 1; time <= horizon; ++time)
                    cumulative[time] = cumulative[time - 1] + promised[source][time];
                int durable = std::numeric_limits<int>::max();
                bool safe = fixed[source][horizon].owner == 1;
                for (int time = horizon; time >= 0; --time) {
                    auto position = fixed[source][time];
                    if (position.owner != 1) safe = false;
                    if (safe) {
                        durable = std::min(durable, position.troops - cumulative[time]);
                        available[source][time] = std::max(0, durable - caution[source]);
                    }
                }
                if (!safe && !cumulative[horizon]) available[source][0] = mobile(source);
            }

            Plan best;
            int bestTime = 0;
            for (int target = 0; target < size; ++target) {
                const Node& point = state.nodes[target];
                if (targeted[target] || point.owner != 0 || fixed[target][horizon].owner == 1) continue;
                for (int time = 2; time <= horizon && time + 1 < remaining; ++time) {
                    const bool neutral = fixed[target][time - 1].owner == 0;
                    int exact = captureCost(target, time, false);
                    int predicted = captureCost(target, time, true);
                    if (!exact && !predicted) continue;
                    int response = reaction[target][time];
                    if (neutral) response /= 4;
                    if (time <= nearestFoe[target] && point.owner == 0) response = 0;
                    int need = std::max(predicted, (exact * 4 + 4) / 5) + response;
                    const bool contested = nearestFoe[target] <= time + 2;
                    if (neutral && contested && state.turn > 1) need += (point.growth + 1) / 2;
                    if (!neutral) need += point.growth + 2;
                    if (neutral && (remaining - time) * point.growth <= exact + 2) continue;

                    int have = 0;
                    Donor donorsNow[mapSize];
                    int length = 0;
                    for (int index = 1; index < size; ++index) {
                        const int source = donors[target][index];
                        const int travel = state.dist[source][target];
                        if (travel > time) break;
                        int wait = time - travel;
                        int limit = neutral ? 6 : 5;
                        if (wait > limit || !available[source][wait]) continue;
                        // Reserve at most the troops that can still join precisely at impact.
                        int capacity = available[source][wait];
                        double cost = travel + wait * (neutral ? 0.82 : 0.94) +
                                      std::max(0, 5 - nearestFoe[source]) * 0.45;
                        donorsNow[length++] = {source, wait, capacity, cost};
                        have += capacity;
                    }
                    if (have < need) continue;
                    std::sort(donorsNow, donorsNow + length, [](const Donor& a, const Donor& b) {
                        return a.cost < b.cost;
                    });
                    Plan plan;
                    plan.destination = target;
                    int payment = need;
                    int immediacy = 0;
                    double totalCost = 0;
                    for (int index = 0; index < length && need > 0; ++index) {
                        const Donor& donor = donorsNow[index];
                        int amount = std::min(need, donor.capacity);
                        plan.sent[donor.source] = amount;
                        totalCost += (donor.cost + 0.35 * donor.wait) * amount;
                        if (!donor.wait) immediacy += amount;
                        need -= amount;
                    }
                    // Income and route control repay the troops spent taking a neutral.
                    double local = (0.11 + support[target][1]) /
                                   (0.18 + support[target][1] + support[target][2]);
                    if (state.turn <= 2 && neutral) local = 0.52;
                    double payoff = (point.growth + 0.65) * std::min(32, remaining - time);
                    payoff *= neutral ? (0.96 + local * 0.25) : (1.14 + local * 0.88);
                    if (neutral && contested) payoff *= 1.08;
                    if (!neutral && influence[1] > influence[2] + 6 && remaining < 40) payoff *= 0.82;
                    double spent = 15.0 + payment * 0.27 + exact * (neutral ? 0.52 : 0.10);
                    double effort = 3.0 + totalCost / std::max(1, payment);
                    plan.value = payoff * (0.9 + 0.1 * immediacy / std::max(1, payment)) / (spent * effort);
                    if (plan.value > best.value) {
                        best = plan;
                        bestTime = time;
                    }
                }
            }
            if (best.destination < 0) break;
            targeted[best.destination] = true;
            for (int source = 0; source < size; ++source) {
                if (!best.sent[source]) continue;
                int wait = bestTime - state.dist[source][best.destination];
                if (wait) promised[source][wait] += best.sent[source];
                else send(source, best.destination, best.sent[source]);
            }
        }
        // Leave the current share of scheduled attacks in place until its departure turn.
        for (int source = 0; source < size; ++source) {
            if (state.nodes[source].owner != 1) continue;
            int committed = 0;
            for (int time = 1; time <= horizon; ++time) {
                committed += promised[source][time];
                auto position = fixed[source][time];
                if (position.owner != 1) continue;
                int projectedAdded = std::max(0, position.troops - stock[source]);
                reservedForLater[source] = std::max(reservedForLater[source], committed - projectedAdded);
            }
            caution[source] += std::min(mobile(source), reservedForLater[source]);
        }
    }

    void laySiege() {
        if (remaining <= 7) return;
        int allIncome[3]{};
        for (const Node& point : state.nodes) allIncome[point.owner] += point.growth;
        if (allIncome[1] < 12) return;
        Plan best;
        for (int target = 0; target < size; ++target) {
            const Node& point = state.nodes[target];
            if (point.owner != 2 || fixed[target][horizon].owner == 1) continue;
            for (int impact = 3; impact <= std::min(10, horizon); ++impact) {
                Plan action;
                action.destination = target;
                int force = 0;
                int nearby = 0;
                int ownSupply = 0;
                int rivalSupply = 0;
                for (int source = 0; source < size; ++source) {
                    const Node& node = state.nodes[source];
                    int travel = state.dist[source][target];
                    if (travel && travel <= impact + 1 && node.owner == 2)
                        rivalSupply += node.growth / (travel > 5 ? 2 : 1);
                    if (node.owner != 1 || travel > impact || impact - travel > 4) continue;
                    if (fixed[source][travel].owner != 1) continue;
                    int troops = mobile(source);
                    if (troops < std::max(3, node.growth)) continue;
                    bool economic = false;
                    for (int site = 0; site < size; ++site) {
                        const Node& neutral = state.nodes[site];
                        int reach = state.dist[source][site];
                        if (neutral.owner || neutral.growth < 3 || fixed[site][horizon].owner != 0 ||
                            reach > 7 || nearestFoe[site] + 2 < reach) continue;
                        if (neutral.troops + 1 <= troops + 5 * node.growth) economic = true;
                    }
                    if (economic && allIncome[0] >= 6) continue;

                    int contribution = std::max(0, troops - node.growth);
                    action.sent[source] = contribution;
                    force += contribution;
                    ownSupply += node.growth;
                    nearby += travel <= 5 ? contribution : 0;
                }
                if (force < 16 || nearby * 3 < force) continue;
                int garrison = trend[target][impact].owner == 2 ? trend[target][impact].troops : 0;
                int threshold = garrison + reaction[target][impact] / 2;
                int production = ownSupply - point.growth - rivalSupply / 2;
                if (force < threshold * 0.68 || (force < threshold && production < 2)) continue;
                if (force < threshold + 8 && allIncome[1] + 8 < allIncome[2]) continue;
                int proposed = std::min(force, std::max(16, threshold + point.growth * 2 + 12));
                double merit = (point.growth + 0.8) *
                               (0.9 + (proposed + 2 * std::max(0, production)) / (threshold + 16.0)) /
                               (impact + 3.0);
                if (merit <= best.value) continue;
                int left = proposed;
                for (int index = 1; index < size; ++index) {
                    int source = donors[target][index];
                    action.sent[source] = std::min(action.sent[source], left);
                    left -= action.sent[source];
                }
                action.value = merit;
                best = action;
            }
        }
        if (best.destination >= 0) {
            for (int source = 0; source < size; ++source)
                if (best.sent[source]) send(source, best.destination, best.sent[source]);
        }
    }

    void supply() {
        if (remaining <= 7) return;
        int quiet[mapSize]{};
        for (int source = 0; source < size; ++source) {
            if (state.nodes[source].owner != 1 || !mobile(source)) continue;
            int localEnemy = nearestFoe[source];
            bool developing = false;
            for (int dest = 0; dest < size; ++dest) {
                const Node& point = state.nodes[dest];
                if (point.owner == 0 && state.dist[source][dest] + 2 < localEnemy &&
                    state.dist[source][dest] <= 7 && point.growth >= 2 &&
                    fixed[dest][horizon].owner == 0 &&
                    point.troops + 1 <= mobile(source) + 5 * state.nodes[source].growth) {
                    developing = true;
                    break;
                }
            }
            if (developing) quiet[source] = 1;
        }
        for (int source = 0; source < size; ++source) {
            if (state.nodes[source].owner != 1 || !mobile(source) || quiet[source]) continue;
            const bool evacuate = fixed[source][horizon].owner != 1;
            if (!evacuate && nearestFoe[source] <= 3) continue;
            int best = -1;
            double merit = 0;
            for (int dest = 0; dest < size; ++dest) {
                if (source == dest || state.nodes[dest].owner != 1) continue;
                int time = state.dist[source][dest];
                if (time > horizon || time + 2 >= remaining || fixed[dest][time].owner != 1) continue;
                if (fixed[dest][std::min(horizon, time + 4)].owner != 1) continue;
                int advance = nearestFoe[source] - nearestFoe[dest];
                if (!evacuate && advance < 2) continue;
                double progress = evacuate ? 4.0 : static_cast<double>(advance);
                double proximity = 2.0 + std::max(0, nearestFoe[dest] - 3) * 0.45;
                int arriving = fixed[dest][time].troops;
                double value = (progress + state.nodes[dest].growth * 0.22) /
                               ((time + 2.0) * proximity * (1.0 + arriving / 100.0));
                if (value > merit) {
                    merit = value;
                    best = dest;
                }
            }
            if (best >= 0) send(source, best, mobile(source));
        }
    }
};
}

std::vector<Order> decide(const State& s) {
    static RecentRoutes routes;
    routes.observe(s);
    Campaign board(s, routes);
    board.takeCover();
    board.reserveForNearbyAttacks();
    int current[3]{};
    int forecast[3]{};
    int predictiveHorizon = std::min(board.horizon, 7);
    for (int node = 0; node < board.size; ++node) {
        current[s.nodes[node].owner] += s.nodes[node].growth;
        forecast[board.fixed[node][predictiveHorizon].owner] += s.nodes[node].growth;
    }
    int growthEdge = current[1] - current[2] + forecast[1] - forecast[2];
    if (s.turn > 2 && s.turn < 60 && forecast[0] >= 4 && growthEdge <= -3)
        board.coordinateExpansion();
    board.campaign();
    if (forecast[0] <= 6 && growthEdge < -4) board.laySiege();
    board.supply();
    return std::move(board.orders);
}



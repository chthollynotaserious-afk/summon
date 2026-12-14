#include "engine.hpp"
#include <vector>
#include <algorithm>

// Improved bot: focus on expansion and defense balance
std::vector<Order> decide(const State& s) {
    std::vector<Order> orders;
    
    const int n = (int)s.nodes.size();
    
    // Count enemy threats to each node
    std::vector<int> enemy_threat(n, 0);
    for (const auto& f : s.fleets) {
        if (f.owner == 2) {
            enemy_threat[f.to] += f.troops;
        }
    }
    
    // Find our nodes and their strategic value
    struct NodeInfo {
        int idx;
        int troops;
        int threat;
        bool needs_defense;
        int growth;
    };
    
    std::vector<NodeInfo> my_nodes;
    for (int i = 0; i < n; ++i) {
        if (s.nodes[i].owner == 1 && s.nodes[i].troops > 0) {
            NodeInfo info;
            info.idx = i;
            info.troops = s.nodes[i].troops;
            info.threat = enemy_threat[i];
            info.needs_defense = (info.threat >= s.nodes[i].troops * 0.7);
            info.growth = s.nodes[i].growth;
            my_nodes.push_back(info);
        }
    }
    
    // Sort: defend first, then expand from safe nodes
    std::sort(my_nodes.begin(), my_nodes.end(), [](const NodeInfo& a, const NodeInfo& b) {
        if (a.needs_defense != b.needs_defense) return a.needs_defense;
        if (a.threat != b.threat) return a.threat > b.threat;
        return a.troops > b.troops;
    });
    
    for (const auto& node : my_nodes) {
        int from = node.idx;
        
        if (node.needs_defense) {
            // Defensive: send troops to reinforce threatened nodes
            int best_reinforce = -1;
            int best_threat_diff = 999999;
            
            for (int i = 0; i < n; ++i) {
                if (s.nodes[i].owner == 1 && i != from) {
                    int diff = enemy_threat[i] - s.nodes[i].troops;
                    if (diff > 0 && diff < best_threat_diff) {
                        best_threat_diff = diff;
                        best_reinforce = i;
                    }
                }
            }
            
            if (best_reinforce >= 0 && node.troops > 2) {
                int send = std::min(node.troops - 1, best_threat_diff + node.troops / 3);
                if (send > 0) {
                    orders.push_back({from, best_reinforce, send});
                }
            }
        } else {
            // Offensive: expand to neutral or weak enemy nodes
            int best_target = -1;
            double best_score = -1e9;
            
            for (int to = 0; to < n; ++to) {
                if (s.nodes[to].owner == 1) continue;
                
                int d = s.dist[from][to];
                double score = 0;
                
                if (s.nodes[to].owner == 0) {
                    // Neutral: prioritize high growth, low threat
                    score = 100 + s.nodes[to].growth * 30 - enemy_threat[to] * 2;
                } else {
                    // Enemy: only attack if we have advantage
                    int our_force = node.troops / 2;
                    int their_force = s.nodes[to].troops + enemy_threat[to];
                    if (our_force > their_force * 1.2) {
                        score = 50 - d * 3;
                    } else {
                        continue; // Skip weak attacks
                    }
                }
                
                // Distance penalty
                score -= d * 8;
                
                if (score > best_score) {
                    best_score = score;
                    best_target = to;
                }
            }
            
            if (best_target >= 0 && node.troops > 1) {
                int send = node.troops / 2;
                orders.push_back({from, best_target, send});
            }
        }
    }
    
    return orders;
}
#pragma once

#include <cctype>
#include <cstdint>
#include <map>
#include <string>
#include <vector>

class ClimateAdvertisements {
 public:
  void observe(const std::string &allowed, const std::string &address,
               const std::vector<uint8_t> &bytes, uint32_t now) {
    if (bytes.size() < 9 || bytes.size() > 31 || (bytes.front() & 0xe1) != 0x40)
      return;
    // PVVX alternates climate packets with voltage and GPIO packets.  Keep climate.
    const size_t first_object = bytes[1] == 0 ? 3 : 1;
    if (bytes[first_object] != 1) return;
    std::string mac;
    for (unsigned char c : address)
      if (std::isxdigit(c)) mac += static_cast<char>(std::tolower(c));
    if (mac.size() != 12 || allowed.find("," + mac + ",") == std::string::npos)
      return;
    if (packets_.size() >= 16 && packets_.count(mac) == 0) return;
    static constexpr char digits[] = "0123456789abcdef";
    std::string hex;
    for (uint8_t b : bytes) {
      hex += digits[b >> 4];
      hex += digits[b & 15];
    }
    packets_[mac] = {now, hex};
  }

  bool has_pending(uint32_t now) const {
    for (const auto &item : packets_)
      if (now - item.second.at <= 65000) return true;
    return false;
  }

  std::string take(uint32_t now) {
    std::string json = "{";
    for (const auto &item : packets_) {
      if (now - item.second.at > 65000) continue;
      if (json.size() > 1) json += ',';
      json += "\"" + item.first + "\":\"" + item.second.hex + "\"";
    }
    packets_.clear();
    return json + '}';
  }

 private:
  struct Packet {
    uint32_t at;
    std::string hex;
  };
  std::map<std::string, Packet> packets_;
};

inline ClimateAdvertisements &climate_advertisements() {
  static ClimateAdvertisements packets;
  return packets;
}

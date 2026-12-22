 [README.md](https://github.com/user-attachments/files/36727456/README.md)
# TrustLens — Crisis Misinformation & Fake Media Detector

TrustLens provides cautious, explainable signals for suspicious crisis-related messages and images. It is not a fact-checking authority and cannot prove whether media is authentic.

## Architecture

| Input | Analysis Engine |
|---|---|
| Text | Dual AI Engines + lightweight heuristic pattern scan |
| Image | Visual AI Engine |

The lightweight pattern scan checks for urgency, payment requests, sensitive-information requests, forwarding pressure, and links. It is a clue-only signal and never modifies AI scores.

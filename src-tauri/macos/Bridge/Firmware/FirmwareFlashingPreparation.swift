import Foundation
public enum FirmwareFlashingPreparation {
    public enum Hardware: String, Sendable {
        case hw1 = "HW1"
        case hw2 = "HW2"

        public var preparationTip: String {
            switch self {
            case .hw1:
                return NSLocalizedString("当前为HW1.0烧录步骤。HW2.0同时按下语音键+电源键即可", comment: "")
            case .hw2:
                return NSLocalizedString("HW2 为解决电池过充卡死问题，已拆分为两条供电链路，因此烧录供电时需要同时按住电源键。", comment: "")
            }
        }

        public var holdInstruction: String {
            switch self {
            case .hw1: return NSLocalizedString("按住语音键。", comment: "")
            case .hw2: return NSLocalizedString("同时按住语音键和电源键。", comment: "")
            }
        }

        public var usbInstruction: String {
            switch self {
            case .hw1: return NSLocalizedString("按住语音键后，接入支持数据传输的 USB 线供电。", comment: "")
            case .hw2: return NSLocalizedString("同时按住语音键和电源键后，接入支持数据传输的 USB 线供电。", comment: "")
            }
        }
    }
}

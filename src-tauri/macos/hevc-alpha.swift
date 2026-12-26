// ffmpeg writes raw, unpremultiplied BGRA to stdin. Preserve both stride and alpha.
import Foundation
import AVFoundation
import CoreVideo
import VideoToolbox

struct ConversionError: LocalizedError {
    let message: String
    init(_ text: String) { message = text }
    var errorDescription: String? { message }
}

func encode(_ output: URL, width: Int, height: Int, fps: Int32) throws {
    let writer = try AVAssetWriter(outputURL: output, fileType: .mov)
    let settings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.hevcWithAlpha,
        AVVideoWidthKey: width, AVVideoHeightKey: height,
        AVVideoCompressionPropertiesKey: [
            kVTCompressionPropertyKey_AlphaChannelMode as String: kVTAlphaChannelMode_StraightAlpha
        ]
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input,
        sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: width,
            kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any]
        ])
    guard writer.canAdd(input) else { throw ConversionError("当前系统不支持 HEVC 透明画面") }
    writer.add(input)
    guard writer.startWriting() else { throw ConversionError(writer.error?.localizedDescription ?? "无法开始编码") }
    writer.startSession(atSourceTime: .zero)
    defer { if writer.status == .writing { writer.cancelWriting() } }
    guard let pool = adaptor.pixelBufferPool else { throw ConversionError("无法分配透明画面缓冲区") }
    let source = FileHandle.standardInput
    let bytes = width * height * 4
    var count: Int64 = 0
    while true {
        let haveFrame = try autoreleasepool { () throws -> Bool in
            var frame = Data()
            while frame.count < bytes {
                guard let chunk = try source.read(upToCount: bytes - frame.count), !chunk.isEmpty else {
                    if frame.isEmpty { return false }
                    throw ConversionError("输入画面不完整")
                }
                frame.append(chunk)
            }
            let deadline = ProcessInfo.processInfo.systemUptime + 30
            while !input.isReadyForMoreMediaData {
                guard writer.status == .writing, ProcessInfo.processInfo.systemUptime < deadline else {
                    throw ConversionError(writer.error?.localizedDescription ?? "编码器等待超时")
                }
                Thread.sleep(forTimeInterval: 0.003)
            }
            var ref: CVPixelBuffer?
            guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &ref) == kCVReturnSuccess,
                  let pixel = ref,
                  CVPixelBufferLockBaseAddress(pixel, []) == kCVReturnSuccess else {
                throw ConversionError("无法分配当前画面")
            }
            let copied = frame.withUnsafeBytes { (data: UnsafeRawBufferPointer) -> Bool in
                let stride = CVPixelBufferGetBytesPerRow(pixel)
                guard let target = CVPixelBufferGetBaseAddress(pixel), let src = data.baseAddress,
                      stride >= width * 4 else { return false }
                for y in 0..<height {
                    target.advanced(by: y * stride).copyMemory(from: src.advanced(by: y * width * 4), byteCount: width * 4)
                }
                return true
            }
            CVPixelBufferUnlockBaseAddress(pixel, [])
            guard copied, adaptor.append(pixel, withPresentationTime: CMTime(value: count, timescale: fps)) else {
                throw ConversionError(writer.error?.localizedDescription ?? "写入画面失败")
            }
            count += 1
            return true
        }
        if !haveFrame { break }
    }
    guard count > 0 else { throw ConversionError("视频没有画面") }
    writer.endSession(atSourceTime: CMTime(value: count, timescale: fps))
    input.markAsFinished()
    let done = DispatchSemaphore(value: 0)
    writer.finishWriting { done.signal() }
    guard done.wait(timeout: .now() + 60) == .success, writer.status == .completed else {
        throw ConversionError(writer.error?.localizedDescription ?? "视频编码未完成")
    }
}

do {
    let args = CommandLine.arguments
    guard args.count == 5, let w = Int(args[2]), let h = Int(args[3]), let fps = Int32(args[4]),
          (1...8192).contains(w), (1...8192).contains(h), (1...60).contains(fps) else {
        throw ConversionError("需要输出路径、宽度、高度和帧率")
    }
    try encode(URL(fileURLWithPath: args[1]), width: w, height: h, fps: fps)
} catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}

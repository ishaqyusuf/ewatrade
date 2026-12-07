import { useColorScheme } from "@/hooks/use-color"
import { THEME } from "@/lib/theme"
import { cn } from "@/lib/utils"
import { camel } from "@ewatrade/utils"
import * as HugeIcons from "@hugeicons/core-free-icons"
import { HugeiconsIcon, type HugeiconsProps } from "@hugeicons/react-native"
import type { ComponentType } from "react"
import { View } from "react-native"
import Svg, { Path, Rect } from "react-native-svg"

export type LucideProps = Omit<HugeiconsProps, "icon" | "altIcon" | "showAlt">
type IconThemeOverride = keyof typeof THEME | ""
export type IconProps = LucideProps & {
  as?: ComponentType<LucideProps>
  inverted?: boolean
  name?: IconKeys
  theme?: IconThemeOverride
}
type LucideIcon = ComponentType<LucideProps>
type HugeIconName = keyof typeof HugeIcons

type HugeIconElement = [string, Record<string, string>]

// @hugeicons/react-native has no <ellipse>, so icons like InternetIcon lose
// their meridian. Draw each ellipse as two arcs instead.
function withEllipsesAsPaths(icon: HugeiconsProps["icon"] | undefined) {
  if (!Array.isArray(icon)) return icon
  return (icon as HugeIconElement[]).map(([tag, attrs]) => {
    if (tag !== "ellipse") return [tag, attrs]
    const { cx, cy, rx, ry, ...rest } = attrs
    const x = Number(cx) - Number(rx)
    const d = `M${x} ${cy}a${rx} ${ry} 0 1 0 ${2 * Number(rx)} 0a${rx} ${ry} 0 1 0 ${-2 * Number(rx)} 0`
    return ["path", { ...rest, d }]
  }) as HugeiconsProps["icon"]
}

function hugeIcon(name: HugeIconName): LucideIcon {
  const icon = withEllipsesAsPaths(
    HugeIcons[name] as HugeiconsProps["icon"] | undefined,
  )

  return function HugeIconComponent({
    strokeWidth = 1.8,
    size = 24,
    ...props
  }: LucideProps) {
    const resolvedIcon = icon ?? (HugeIcons.X as HugeiconsProps["icon"])

    if (__DEV__ && !icon) {
      console.warn(
        `[Icon] Missing Hugeicon export for "${name}", falling back to X.`,
      )
    }

    return (
      <HugeiconsIcon
        icon={resolvedIcon}
        size={size}
        strokeWidth={strokeWidth}
        {...props}
      />
    )
  }
}

const Activity = hugeIcon("Activity")
const AlertCircle = hugeIcon("AlertCircle")
const AppWindow = hugeIcon("ComputerIcon")
const ArrowLeft = hugeIcon("ArrowLeft")
// A straight arrow; ChevronRight is the chevron.
const ArrowRight = hugeIcon("ArrowRight02Icon")
const BarChart2 = hugeIcon("Analytics01Icon")
const BarChart3 = hugeIcon("AnalyticsUpIcon")
const Bell = hugeIcon("Notification03Icon")
const Briefcase = hugeIcon("Briefcase")
const Building = hugeIcon("Building")
const Building2 = hugeIcon("Building02Icon")
const Calendar = hugeIcon("Calendar")
const CalendarCheck = hugeIcon("CalendarCheckIn01Icon")
const AudioLines = hugeIcon("AudioWave01Icon")
const Camera = hugeIcon("Camera")
const Video = hugeIcon("Video01Icon")
const Play = hugeIcon("PlayIcon")
const Mic = hugeIcon("Mic01Icon")
const Calculator = hugeIcon("CalculatorIcon")
const ChartNoAxesColumn = hugeIcon("Analytics01Icon")
const Check = hugeIcon("Check")
const CheckCircle2 = hugeIcon("CheckmarkCircle01Icon")
const CheckSquare = hugeIcon("CheckmarkSquare01Icon")
const ChevronDown = hugeIcon("ArrowDown01Icon")
const ChevronLeft = hugeIcon("ArrowLeft01Icon")
const ChevronRight = hugeIcon("ArrowRight01Icon")
const ChevronUp = hugeIcon("ArrowUp01Icon")
const CircleCheck = hugeIcon("CircleCheck")
const CircleDollarSign = hugeIcon("DollarCircleIcon")
const ClipboardCheck = hugeIcon("ClipboardCheck")
const ClipboardList = hugeIcon("ClipboardList")
const Clock = hugeIcon("Clock")
const CreditCard = hugeIcon("CreditCard")
const Delete = hugeIcon("Delete")
const DoorOpen = hugeIcon("Door01Icon")
const Download = hugeIcon("Download01Icon")
const Upload = hugeIcon("Upload01Icon")
const BarcodeScan = hugeIcon("BarcodeScanIcon")
const Flashlight = hugeIcon("FlashlightIcon")
const FlashOff = hugeIcon("FlashOffIcon")
const Eye = hugeIcon("EyeIcon")
const EyeOff = hugeIcon("ViewOffIcon")
const Fence = hugeIcon("FenceIcon")
const FilePenLine = hugeIcon("FileEditIcon")
const FileText = hugeIcon("File02Icon")
const Paperclip = hugeIcon("Attachment01Icon")
const FolderPlus = hugeIcon("FolderAddIcon")
const FingerPrint = hugeIcon("FingerPrintIcon")
const FingerPrintScan = hugeIcon("FingerPrintScanIcon")
const Gavel = hugeIcon("JudgeIcon")
const Globe = hugeIcon("InternetIcon")
const GripHorizontal = hugeIcon("DragDropHorizontalIcon")
const HardHat = hugeIcon("ConstructionIcon")
const Hash = hugeIcon("Hash")
const HelpCircle = hugeIcon("HelpCircleIcon")
const Hourglass = hugeIcon("Hourglass")
const House = hugeIcon("House")
const Image = hugeIcon("Image01Icon")
const Info = hugeIcon("Info")
const Layers = hugeIcon("Layers01Icon")
const LayoutDashboard = hugeIcon("LayoutDashboard")
const LayoutGrid = hugeIcon("LayoutGrid")
const Link = hugeIcon("Link01Icon")
const List = hugeIcon("List")
const ListChecks = hugeIcon("CheckListIcon")
const ListX = hugeIcon("ListViewIcon")
const Loader2 = hugeIcon("Loading03Icon")
const LocateIcon = hugeIcon("Location01Icon")
const Lock = hugeIcon("Lock")
function Padlock({ color, size = 24, strokeWidth = 1.9 }: LucideProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
    >
      <Rect x={4} y={11} width={16} height={10} rx={2} />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Svg>
  )
}
const LogOut = hugeIcon("Logout01Icon")
const Mail = hugeIcon("Mail")
const MapPin = hugeIcon("MapPin")
const MessageCircle = hugeIcon("Message01Icon")
const WhatsApp = hugeIcon("WhatsappIcon")
const Copy = hugeIcon("Copy01Icon")
const Minus = hugeIcon("Minus")
const MoreHorizontal = hugeIcon("MoreHorizontal")
const Undo2 = hugeIcon("Undo02Icon")
const WandSparkles = hugeIcon("MagicWand01Icon")
const Sparkles = hugeIcon("SparklesIcon")
const ArrowUp = hugeIcon("ArrowUp02Icon")
const ArrowDown = hugeIcon("ArrowDown02Icon")
const ArrowLeftRight = hugeIcon("ArrowDataTransferHorizontalIcon")
const Store = hugeIcon("Store01Icon")
const Package = hugeIcon("PackageIcon")
const Pencil = hugeIcon("Pencil")
const SquarePen = hugeIcon("PencilEdit02Icon")
const Star = hugeIcon("StarIcon")
const Contact = hugeIcon("ContactBookIcon")
const Phone = hugeIcon("Phone")
const PieChart = hugeIcon("PieChart")
const Pin = hugeIcon("Pin")
const Plus = hugeIcon("Plus")
const PlusCircle = hugeIcon("PlusSignCircleIcon")
const Receipt = hugeIcon("Receipt")
const ReceiptText = hugeIcon("ReceiptTextIcon")
const RefreshCw = hugeIcon("RefreshIcon")
const Search = hugeIcon("Search")
const Settings = hugeIcon("Settings")
const Share = hugeIcon("Share")
const Square = hugeIcon("SquareIcon")
const ShieldCheck = hugeIcon("SecurityCheckIcon")
const SecurityPassword = hugeIcon("SecurityPasswordIcon")
const SlidersHorizontal = hugeIcon("FilterHorizontalIcon")
const StickyNote = hugeIcon("StickyNote")
const Tag = hugeIcon("Tag01Icon")
const Trash = hugeIcon("Trash")
const TrendingDown = hugeIcon("AnalyticsDownIcon")
const TrendingUp = hugeIcon("AnalyticsUpIcon")
const TriangleAlert = hugeIcon("AlertTriangle")
const Truck = hugeIcon("Truck")
const User = hugeIcon("User")
const UserCog = hugeIcon("UserCog")
const UserPlus = hugeIcon("UserPlus")
const Users = hugeIcon("Users")
const UserX = hugeIcon("UserX")
const Warehouse = hugeIcon("Warehouse")
const Wallet = hugeIcon("Wallet")
const Wind = hugeIcon("Wind")
const WifiOff = hugeIcon("WifiOff01Icon")
const Wrench = hugeIcon("Wrench")
const X = hugeIcon("X")
const XCircle = hugeIcon("XCircle")
const Zap = hugeIcon("Zap")
const Route = hugeIcon("RouteIcon")
const RotateCw = hugeIcon("RotateClockwiseIcon")
const Ban = hugeIcon("CancelSquareIcon")
const CameraOff = hugeIcon("CameraOff02Icon")
const Printer = hugeIcon("PrinterIcon")
const QrCodeScan = hugeIcon("QrCodeScanIcon")
const ShoppingBag = hugeIcon("ShoppingBag01Icon")
const ShoppingCart = hugeIcon("ShoppingCart01Icon")
const Smartphone = hugeIcon("SmartPhone01Icon")
// type T = IconProps['strokeWidth']
const iconSizes = {
  xs: 12,
  sm: 16,
  base: 20,
  md: 24,
  lg: 28,
  xl: 32,
  "2xl": 40,
}
// type T = IconProps['strokeWidth']
function IconImpl({
  as: IconComponent,
  inverted,
  name,
  theme,
  ...props
}: IconProps) {
  const { colorScheme } = useColorScheme()
  const themeOverride =
    theme === "dark" || theme === "light" ? theme : undefined
  const iconColorScheme = themeOverride
    ? themeOverride
    : inverted
      ? colorScheme === "dark"
        ? "light"
        : "dark"
      : colorScheme
  const className = typeof props.className === "string" ? props.className : ""
  const textClass = className
    .split(" ")
    ?.reverse()
    ?.find((a) => a?.startsWith("text-"))
  const textToken = textClass?.slice(5)
  const [colorToken, opacityToken] = (textToken || "").split("/")
  let color: string | undefined
  try {
    color = colorToken ? camel(colorToken.split("-").join(" ")) : undefined
  } catch {
    color = undefined
  }
  const parsedOpacity = opacityToken ? Number(opacityToken) : undefined
  const opacity =
    parsedOpacity === undefined || Number.isNaN(parsedOpacity)
      ? undefined
      : parsedOpacity > 1
        ? parsedOpacity / 100
        : parsedOpacity

  const themedColor =
    color && iconColorScheme === "dark"
      ? THEME.dark[color]
      : color
        ? THEME.light[color]
        : undefined
  const resolvedColor = props.color || themedColor || color
  const styleFromClass = {
    color: resolvedColor,
    ...(opacity !== undefined ? { opacity } : {}),
  }
  props.color = resolvedColor
  props.style = props.style ? [props.style, styleFromClass] : styleFromClass

  let sizestr =
    className
      .split(" ")
      ?.find((a) => a.startsWith("size-"))
      ?.split("-")?.[1] ?? ""
  if (sizestr?.startsWith("[")) {
    sizestr = sizestr.replace(/[\[\]px]/g, "")
  }
  sizestr = iconSizes[sizestr] || sizestr || iconSizes?.base

  props.size = +sizestr || props.size
  if (!IconComponent)
    IconComponent = (name ? appIcons[name] : null) ?? appIcons.X
  const otherClasses = className
    .split(" ")
    .filter((a) => ["size-", "text-"].every((b) => !a?.startsWith(b)))
  if (otherClasses?.length)
    return (
      <View className={cn(otherClasses.join(" "))}>
        <IconComponent {...props} />
      </View>
    )
  return <IconComponent {...props} />
}

function IconRoot({
  // as: IconComponent,
  className,
  size = "size-base",

  ...props
}: IconProps) {
  return (
    <IconImpl
      // as={IconComponent}
      className={cn("text-foreground", className)}
      size={size}
      {...props}
    />
  )
}
// function camel(str?: string) {
//   if (!str) return str;
//   return str.replace(
//     /^([A-Z])|\s(\w)/g,
//     function (match: any, p1: any, p2: any, offset: any) {
//       if (p2) return p2.toUpperCase();
//       return p1.toLowerCase();
//     }
//   );
// }

const appIcons = {
  AppWindow,
  Activity,
  analytics: BarChart2,
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  BarChart3,
  Bell,
  Briefcase,
  Building,
  Building2,
  Calendar,
  CalendarCheck,
  AudioLines,
  Camera,
  CameraOff,
  Video,
  Play,
  Mic,
  Calculator,
  Check,
  CheckSquare,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CircleCheck,
  CircleDollarSign,
  CreditCard,
  Delete,
  DoorOpen,
  Download,
  Upload,
  BarcodeScan,
  Flashlight,
  FlashOff,
  Eye,
  EyeOff,
  Fence,
  FilePenLine,
  FileText,
  Paperclip,
  FingerPrint,
  FingerPrintScan,
  FolderPlus,
  Gavel,
  Globe,
  GripHorizontal,
  HardHat,
  Hash,
  HelpCircle,
  home: LayoutDashboard,
  Hourglass,
  House,

  Image,
  Info,
  Layers,
  jobs: Briefcase,
  LayoutDashboard,
  LayoutGrid,
  Link,
  List,
  ListChecks,
  ListX,
  LocateIcon,
  Loader2,
  Lock,
  Padlock,
  LogOut,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  more: MoreHorizontal,

  Pencil,
  SquarePen,
  Star,
  Phone,
  PieChart,
  Pin,
  Plus,
  PlusCircle,
  Printer,
  QrCodeScan,
  Receipt,
  ReceiptText,
  RefreshCw,
  Route,
  RotateCw,
  Search,
  settings: Settings,
  Settings,
  Share,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Square,
  ShieldCheck,
  SecurityPassword,
  SlidersHorizontal,
  StickyNote,
  Tag,
  Trash,
  TrendingUp,
  TrendingDown,
  TriangleAlert,
  Undo2,
  UserCog,
  UserPlus,
  Users,
  Contact,
  User,
  UserX,
  Warehouse,
  Wallet,
  WandSparkles,
  WhatsApp,
  Copy,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Store,
  Package,
  Wind,
  WifiOff,
  Wrench,
  X,
  XCircle,
  Zap,
  ChartNoAxesColumn,
  Truck,
}
export type IconKeys = keyof typeof appIcons
export const Icon = Object.assign(IconRoot, appIcons)
